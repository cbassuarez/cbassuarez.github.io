package main

// VPP, run here: the protocol's own runtime (src/core.ts of
// viable-prompt-protocol, bundled into vpp/vpp-core.js by
// scripts/build-vpp.sh) runs in goja. A visitor types a command line and a
// message; the runtime parses them, advances its state and sets the reply's
// contract and footer. No model answers: it shows what VPP requires of one.

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/dop251/goja"
)

//go:embed vpp/vpp-core.js
var vppSource string

var vppProgram = sync.OnceValues(func() (*goja.Program, error) {
	return goja.Compile("vpp-core.js", vppSource, true)
})

type vppTurn struct {
	command, message string
	lines            []string // what the runtime said, already worded
}

type vppSession struct {
	vm     *goja.Runtime
	state  string // the runtime's state after the last turn, as JSON ("null" to start)
	cmd    string
	msg    string
	field  int // 0 the command line, 1 the message
	turns  []vppTurn
	failed string
}

func init() {
	tools["vpp"] = openVPP
	toolFrames["prompt"] = vppFrame
	keyHandlers["prompt"] = vppKey
}

func openVPP(m *tuiModel) {
	v := &vppSession{state: "null", cmd: "!<g>"}
	prog, err := vppProgram()
	if err == nil {
		v.vm = goja.New()
		_, err = v.vm.RunProgram(prog)
	}
	if err != nil {
		v.failed = tuiText.VPPFailed
	}
	s := m.sub("prompt", "Viable Prompt Protocol · run it")
	s.tool = v
	v.field = 1
	m.push(s)
}

// run sends one message through prepareTurn and formatResponse.
func (v *vppSession) run() {
	message := strings.TrimSpace(v.cmd)
	if body := strings.TrimSpace(v.msg); body != "" {
		message += "\n" + body
	}
	if message == "" {
		return
	}
	turn := vppTurn{command: strings.TrimSpace(v.cmd), message: strings.TrimSpace(v.msg)}
	v.vm.Set("vppMessage", message)
	v.vm.Set("vppState", v.state)
	out, err := v.vm.RunString(`(function () {
		var prepared = VPP.prepareTurn(vppMessage, JSON.parse(vppState));
		var body = prepared.status === "ready" ? "(the model's reply goes here)" : "";
		var formatted = VPP.formatResponse(prepared, body, "none", 0);
		return JSON.stringify({prepared: prepared, footer: formatted.footer, body: formatted.body});
	})()`)
	if err != nil {
		turn.lines = []string{tuiText.VPPError + ": " + strings.SplitN(err.Error(), "\n", 2)[0]}
		v.turns = append(v.turns, turn)
		return
	}
	var r struct {
		Prepared struct {
			Status       string `json:"status"`
			AssistantTag string `json:"assistant_tag"`
			TagIndex     int    `json:"tag_index"`
			Command      struct {
				Diagnostics []struct {
					Message string `json:"message"`
					Example string `json:"example"`
				} `json:"diagnostics"`
			} `json:"command"`
			Contract struct {
				Instruction string `json:"instruction"`
			} `json:"content_contract"`
			MustOfferEscape bool            `json:"must_offer_escape"`
			Next            json.RawMessage `json:"next_state"`
			NextParsed      struct {
				Cycle struct {
					Iteration int `json:"iteration"`
					Locus     struct {
						Name string `json:"name"`
					} `json:"locus"`
				} `json:"cycle"`
			} `json:"-"`
		} `json:"prepared"`
		Footer string `json:"footer"`
		Body   string `json:"body"`
	}
	if err := json.Unmarshal([]byte(out.String()), &r); err != nil {
		turn.lines = []string{tuiText.VPPError}
		v.turns = append(v.turns, turn)
		return
	}
	p := r.Prepared
	json.Unmarshal(p.Next, &p.NextParsed)
	tag := fmt.Sprintf("<%s>", p.AssistantTag)
	if p.Status == "ready" {
		turn.lines = append(turn.lines, fmt.Sprintf("→ the reply must be %s, tag %s_%d · cycle %d/3 · locus %s",
			tag, p.AssistantTag, p.TagIndex, p.NextParsed.Cycle.Iteration, p.NextParsed.Cycle.Locus.Name))
		turn.lines = append(turn.lines, p.Contract.Instruction)
		if p.MustOfferEscape {
			turn.lines = append(turn.lines, tuiText.VPPEscape)
		}
	} else {
		turn.lines = append(turn.lines, "→ "+tuiText.VPPInvalid+" "+tag)
		for _, d := range p.Command.Diagnostics {
			turn.lines = append(turn.lines, d.Message+" e.g. "+d.Example)
		}
	}
	turn.lines = append(turn.lines, "\x00"+r.Footer) // \x00: draw as code
	v.state = string(p.Next)
	v.turns = append(v.turns, turn)
	v.msg = ""
}

func vppKey(m *tuiModel, s *screen, key string) bool {
	v, ok := s.tool.(*vppSession)
	if !ok {
		return false
	}
	field := &v.cmd
	if v.field == 1 {
		field = &v.msg
	}
	switch {
	case key == "\x03" || key == "\x04":
		return false // leave
	case key == "\x1b" || (key == "\x1b[D" || key == "\x1bOD") && *field == "":
		m.pop()
	case key == "\t" || key == "\x1b[Z" || key == "\x1b[A" || key == "\x1bOA" || key == "\x1b[B" || key == "\x1bOB":
		v.field = 1 - v.field
	case isEnter(key):
		if v.vm != nil {
			v.run()
		}
	case key == "\x7f" || key == "\x08":
		if r := []rune(*field); len(r) > 0 {
			*field = string(r[:len(r)-1])
		}
	case key == "\x15": // ctrl-u
		*field = ""
	case utf8.RuneCountInString(key) == 1 && key[0] >= ' ' && key != "\x7f":
		if utf8.RuneCountInString(*field) < 200 {
			*field += key
		}
	}
	return true
}

func vppFrame(m *tuiModel, s *screen) ([]string, string, string) {
	v := s.tool.(*vppSession)
	cw := m.contentW()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	room := m.bodyRows() - 1
	var intro []string
	if v.failed != "" {
		intro = wrapWords(v.failed, cw, "", "")
	} else if len(v.turns) == 0 {
		intro = wrapWords(tuiText.VPPHead, cw, "", "")
		intro = append(intro, "")
		for _, ex := range tuiText.VPPTags {
			intro = append(intro, clip(ex, cw))
		}
	}
	// The conversation so far, newest last, trimmed from the top to fit.
	var talk []string
	for _, t := range v.turns {
		talk = append(talk, "")
		talk = append(talk, fg(s.accent)+"▌"+sgrReset+sgrBold+clip(t.command, cw-2)+sgrReset)
		if t.message != "" {
			for _, l := range wrapWords(t.message, cw-2, "", "") {
				talk = append(talk, fg(s.accent)+"▌"+sgrReset+l)
			}
		}
		for _, l := range t.lines {
			if strings.HasPrefix(l, "\x00") {
				for _, piece := range wrapWords(l[1:], cw-2, "", "") {
					talk = append(talk, bg(colCode)+fg(colGold)+" "+piece+" "+sgrReset)
				}
				continue
			}
			talk = append(talk, wrapWords(l, cw, "", "")...)
		}
	}
	input := []string{"",
		vppField(tuiText.VPPLine1, v.cmd, v.field == 0, s.accent, cw),
		vppField(tuiText.VPPMessage, v.msg, v.field == 1, s.accent, cw),
	}
	body := append(append([]string{}, intro...), talk...)
	if over := len(body) + len(input) - room; over > 0 {
		body = body[min(over, len(body)):]
	}
	out = append(out, body...)
	for len(out) < 1+room-len(input) {
		out = append(out, "")
	}
	out = append(out, input...)
	return out, tuiText.PromptKeys, ""
}

// vppField is one input line: its label, what's typed, a cursor when focused.
func vppField(label, text string, focused bool, accent, cw int) string {
	shown := text
	if max := cw - utf8.RuneCountInString(label) - 4; utf8.RuneCountInString(shown) > max && max > 0 {
		r := []rune(shown)
		shown = "…" + string(r[len(r)-max+1:])
	}
	if focused {
		return chip(label, accent) + " " + shown + sgrBold + "▏" + sgrReset
	}
	return tag(" ", accent) + label + " " + shown
}
