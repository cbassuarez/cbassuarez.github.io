package main

// ContinuoNet over SSH. The page's own modules read the bass (continuonet/core.js, bundled by
// scripts/build-continuonet.sh, in goja), the page's own player performs it (continuonet/perform.py),
// and the result is drawn in the terminal or sent as a WAV.

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dop251/goja"
	"github.com/gliderlabs/ssh"
)

//go:embed continuonet/core.js
var continuoSource string

const (
	continuoMost = 42.0 // seconds on screen; at 22.05 kHz this stays under the sound tab's 2 MB
	continuoLong = 60.0 // seconds through a pipe
	continuoPage = "https://cbassuarez.com/labs/continuonet/"
)

var continuoProgram = sync.OnceValues(func() (*goja.Program, error) {
	return goja.Compile("continuonet-core.js", continuoSource, true)
})

type continuoRequest struct {
	Preset     string  `json:"preset,omitempty"`
	Text       string  `json:"text,omitempty"`
	Key        string  `json:"key"`
	Meter      string  `json:"meter"`
	Rounds     int     `json:"rounds"`
	Instrument string  `json:"instrument"`
	Seed       int     `json:"seed"`
	Most       float64 `json:"most"`
}

type continuoPlan struct {
	most   float64
	Config json.RawMessage `json:"config"`
	Rounds int             `json:"rounds"`
	Key    string          `json:"key"`
	Meter  string          `json:"meter"`
	BPM    float64         `json:"bpm"`
	Count  int             `json:"count"`
	Name   string          `json:"name"`
	By     string          `json:"by"`
	Genre  string          `json:"genre"`
	Region string          `json:"region"`
	Labels []struct {
		Name string `json:"name"`
		Fig  string `json:"fig"`
	} `json:"labels"`
}

type continuoReading struct {
	Error  string      `json:"error"`
	Note   *int        `json:"note"`
	Length float64     `json:"length"`
	Cut    bool        `json:"cut"`
	Bass   []float64   `json:"bass"`
	Notes  [][]float64 `json:"notes"` // key, on, off, octave
}

type continuoBass struct{ Name, By, Key, Meter string }

// continuoCall runs one function of the page's code in a runtime of its own.
func continuoCall(name string, args ...any) (goja.Value, error) {
	prog, err := continuoProgram()
	if err != nil {
		return nil, err
	}
	vm := goja.New()
	stop := time.AfterFunc(5*time.Second, func() { vm.Interrupt("took too long") })
	defer stop.Stop()
	if _, err := vm.RunProgram(prog); err != nil {
		return nil, err
	}
	call, ok := goja.AssertFunction(vm.Get("ContinuoNet").ToObject(vm).Get(name))
	if !ok {
		return nil, errors.New("missing " + name)
	}
	values := make([]goja.Value, len(args))
	for i, a := range args {
		values[i] = vm.ToValue(a)
	}
	v, err := call(goja.Undefined(), values...)
	var thrown *goja.Exception
	if errors.As(err, &thrown) {
		if o, ok := thrown.Value().(*goja.Object); ok {
			return nil, errors.New(o.Get("message").String())
		}
	}
	return v, err
}

var continuoBasses = sync.OnceValue(func() []continuoBass {
	v, err := continuoCall("presets")
	if err != nil {
		return nil
	}
	var all []continuoBass
	json.Unmarshal([]byte(v.String()), &all)
	return all
})

var continuoNames = sync.OnceValues(func() (keys, meters []string) {
	prog, err := continuoProgram()
	if err != nil {
		return
	}
	vm := goja.New()
	if _, err := vm.RunProgram(prog); err != nil {
		return
	}
	page := vm.Get("ContinuoNet").ToObject(vm)
	vm.ExportTo(page.Get("keys"), &keys)
	vm.ExportTo(page.Get("meters"), &meters)
	return
})

func planContinuo(r continuoRequest, most float64) (*continuoPlan, error) {
	if len(r.Text) > 2000 {
		return nil, errors.New("That bass is too long to play here. Try the web page.")
	}
	r.Most = most - 4 // leave room for the last chord
	body, _ := json.Marshal(r)
	v, err := continuoCall("plan", string(body))
	if err != nil {
		return nil, err
	}
	p := &continuoPlan{most: most}
	return p, json.Unmarshal([]byte(v.String()), p)
}

func continuoHome() string {
	if h := os.Getenv("CONTINUONET_HOME"); h != "" {
		return h
	}
	return "/opt/continuonet"
}

// performContinuo plays a plan. One performance runs at a time, and never beside a mosh.
func performContinuo(ctx context.Context, p *continuoPlan, rate int, waiting func()) (*continuoReading, []byte, error) {
	script := filepath.Join(continuoHome(), "perform.py")
	if _, err := os.Stat(script); err != nil {
		return nil, nil, errors.New(tuiText.ContinuoMissing)
	}
	select {
	case dmoshTurn <- struct{}{}:
	default:
		if waiting != nil {
			waiting()
		}
		select {
		case dmoshTurn <- struct{}{}:
		case <-ctx.Done():
			return nil, nil, ctx.Err()
		case <-time.After(60 * time.Second):
			return nil, nil, errors.New(tuiText.ContinuoBusy)
		}
	}
	defer func() { <-dmoshTurn }()
	ctx, cancel := context.WithTimeout(ctx, 75*time.Second)
	defer cancel()
	f, err := os.CreateTemp("", "continuonet-*.wav")
	if err != nil {
		return nil, nil, errors.New(tuiText.ContinuoFailed)
	}
	f.Close()
	defer os.Remove(f.Name())
	job, _ := json.Marshal(map[string]any{"config": p.Config, "rate": rate, "most": p.most, "wav": f.Name()})
	python := os.Getenv("CONTINUONET_PYTHON")
	if python == "" {
		python = "python3"
	}
	cmd := exec.CommandContext(ctx, python, script)
	cmd.WaitDelay = 2 * time.Second
	ownGroup(cmd) // the player runs in a child of its own, which has to stop too
	cmd.Stdin = bytes.NewReader(job)
	out, err := cmd.Output()
	if err != nil {
		return nil, nil, errors.New(tuiText.ContinuoFailed)
	}
	r := &continuoReading{}
	if json.Unmarshal(out, r) != nil {
		return nil, nil, errors.New(tuiText.ContinuoFailed)
	}
	if r.Error != "" {
		if r.Note != nil && *r.Note >= 0 && *r.Note < len(p.Labels) {
			l := p.Labels[*r.Note]
			return nil, nil, fmt.Errorf("The player found no way through %s, bass note %d. Try another figure there.", strings.TrimSuffix(l.Name+":"+l.Fig, ":"), *r.Note+1)
		}
		return nil, nil, errors.New(tuiText.ContinuoNoWay)
	}
	wav, err := os.ReadFile(f.Name())
	if err != nil || len(wav) < 1000 {
		return nil, nil, errors.New(tuiText.ContinuoFailed)
	}
	return r, wav, nil
}

func continuoSeed() int { return 1 + rand.Intn(999998) }

// label is what is written under the bass note that sounds at Bass[i].
func (p *continuoPlan) label(i int) (name, fig string) {
	if i >= p.Count*p.Rounds {
		i = len(p.Labels) - 1
	} else {
		i %= p.Count
	}
	return p.Labels[i].Name, p.Labels[i].Fig
}

func (p *continuoPlan) describe() string {
	name := p.Name
	if name == "" {
		name = "Your bass"
	}
	return fmt.Sprintf("%s, %s in %s. Played like this: %s, %s, %.0f quarter notes a minute.", name, p.Key, p.Meter, p.Genre, p.Region, p.BPM)
}

func continuoHelp() string {
	return strings.Join([]string{
		"ContinuoNet: a neural network that realizes figured bass.",
		"",
		"  ssh -t ssh.cbassuarez.com continuonet                       choose or write a bass and see it played",
		"  ssh ssh.cbassuarez.com continuonet C3 G2 A2:6 F2 | mpv -     hear a bass you write",
		"  ssh ssh.cbassuarez.com continuonet --bass Bourrée | mpv -    hear one of the ready-made basses",
		"  ssh ssh.cbassuarez.com continuonet --list                   list them",
		"",
		"Any player that reads a WAV from a pipe will do in place of mpv, or save it with > continuo.wav",
		"",
		"A bass note is a letter, with # or b and an octave if you like: G, F#3, Bb2.",
		"A figure follows a colon: G2:6  D3:#  A2:4-3. A length in quarter notes follows a star: G2:6*2. r is a rest.",
		"",
		"  --key Gm  --meter 3/4  --rounds 2  --harpsichord  --seed 7",
		"",
		"Each playing is different unless you give a seed. On the web: " + continuoPage,
		"",
	}, "\n")
}

func parseContinuoArgs(args []string) (r continuoRequest, list, help bool, err error) {
	r = continuoRequest{Key: "C", Meter: "4/4", Rounds: 2, Instrument: "organ", Seed: continuoSeed()}
	var bass []string
	for i := 0; i < len(args); i++ {
		name, value, joined := strings.Cut(args[i], "=")
		if !strings.HasPrefix(name, "-") {
			bass = append(bass, args[i])
			continue
		}
		switch name {
		case "--help", "-h":
			return r, false, true, nil
		case "--list":
			return r, true, false, nil
		case "--organ", "--harpsichord":
			r.Instrument = name[2:]
			continue
		case "--browser-opener":
			continue
		}
		if !joined {
			if i+1 >= len(args) {
				return r, false, false, fmt.Errorf("%s needs a value.", name)
			}
			i++
			value = args[i]
		}
		switch name {
		case "--key":
			r.Key = value
		case "--meter":
			r.Meter = value
		case "--bass":
			r.Preset = value
		case "--rounds":
			if r.Rounds, err = strconv.Atoi(value); err != nil || r.Rounds < 1 || r.Rounds > 8 {
				return r, false, false, errors.New("--rounds is a number from 1 to 8.")
			}
		case "--seed":
			if r.Seed, err = strconv.Atoi(value); err != nil || r.Seed < 1 || r.Seed > 999999 {
				return r, false, false, errors.New("--seed is a number from 1 to 999999.")
			}
		default:
			return r, false, false, fmt.Errorf("There is no option %s.", name)
		}
	}
	r.Text = strings.Join(bass, " ")
	return r, false, false, nil
}

// handleSSHContinuo is the command without a terminal: words on stderr, sound on stdout.
func handleSSHContinuo(s ssh.Session, args []string) {
	writeContinuo(s.Context(), s, s.Stderr(), args)
}

func writeContinuo(ctx context.Context, out, words io.Writer, args []string) {
	r, list, help, err := parseContinuoArgs(args)
	switch {
	case err != nil:
		fmt.Fprintf(words, "continuonet: %v\n", err)
		return
	case list:
		for _, b := range continuoBasses() {
			fmt.Fprintf(out, "%s\n    %s in %s. %s\n", b.Name, b.Key, b.Meter, b.By)
		}
		return
	case help || r.Text == "" && r.Preset == "":
		fmt.Fprint(out, continuoHelp())
		return
	}
	p, err := planContinuo(r, continuoLong)
	if err != nil {
		fmt.Fprintf(words, "continuonet: %v\n", err)
		return
	}
	fmt.Fprintln(words, p.describe())
	if p.By != "" {
		fmt.Fprintln(words, p.By)
	}
	reading, wav, err := performContinuo(ctx, p, 44100, func() { fmt.Fprintln(words, tuiText.ContinuoWaiting) })
	if err != nil {
		fmt.Fprintf(words, "continuonet: %v\n", err)
		return
	}
	if reading.Cut {
		fmt.Fprintf(words, "This one is long: here are its first %.0f seconds. The web page plays all of it.\n", p.most)
	}
	fmt.Fprintf(words, "Seed %d plays this one again.\n", r.Seed)
	out.Write(wav)
}
