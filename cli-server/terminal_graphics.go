package main

// Native images live outside the row diff renderer. Only a successful response
// to this session's graphics query enables them; TERM names prove nothing.
// Protocol: https://sw.kovidgoyal.net/kitty/graphics-protocol/

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
)

type terminalImagePlacement struct {
	Row, Col      int // one-based cursor position
	Columns, Rows int
}

type terminalGraphics struct {
	mu                           sync.Mutex
	w                            io.Writer
	probeID, imageID             uint32
	queried, resolved, supported bool
	key                          string
	placement                    terminalImagePlacement
}

var graphicsIDFallback atomic.Uint32

func graphicsID() uint32 {
	var raw [4]byte
	if _, err := rand.Read(raw[:]); err == nil {
		if id := binary.BigEndian.Uint32(raw[:]); id != 0 {
			return id
		}
	}
	return 0x80000000 | graphicsIDFallback.Add(1)
}

func newTerminalGraphics(w io.Writer) *terminalGraphics {
	return &terminalGraphics{w: w, probeID: graphicsID(), imageID: graphicsID()}
}

// Probe asks about directly transmitted RGB data, then DA as an ordering fence.
// Query actions store no image. Nothing waits for the response: text/fallback
// rendering can start immediately.
func (g *terminalGraphics) Probe() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.queried {
		return nil
	}
	g.queried = true
	_, err := fmt.Fprintf(g.w, "\x1b_Gi=%d,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c", g.probeID)
	return err
}

// HandleReply consumes graphics replies and the DA fence before application
// keys or composing. A matching successful query is the only positive proof.
func (g *terminalGraphics) HandleReply(key string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if strings.HasPrefix(key, "\x1b_G") {
		if !g.queried || g.resolved || !strings.HasSuffix(key, "\x1b\\") {
			return true
		}
		parts := strings.SplitN(strings.TrimSuffix(strings.TrimPrefix(key, "\x1b_G"), "\x1b\\"), ";", 2)
		if len(parts) != 2 {
			return true
		}
		for _, f := range strings.Split(parts[0], ",") {
			if !strings.HasPrefix(f, "i=") {
				continue
			}
			id, err := strconv.ParseUint(strings.TrimPrefix(f, "i="), 10, 32)
			if err == nil && uint32(id) == g.probeID {
				g.resolved, g.supported = true, parts[1] == "OK"
			}
		}
		return true
	}
	if g.queried && strings.HasPrefix(key, "\x1b[?") && strings.HasSuffix(key, "c") {
		g.resolved = true
		return true
	}
	return false
}

func (g *terminalGraphics) Supported() bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.supported
}

// FilterKeys owns reply demultiplexing for the entire visit, including nested
// pieces and writing. The notification is coalesced; renderers read Supported.
// Closing done releases the forwarder even if a nested consumer has returned.
func (g *terminalGraphics) FilterKeys(keys <-chan string, done <-chan struct{}) (<-chan string, <-chan struct{}) {
	out := make(chan string, 64)
	changed := make(chan struct{}, 1)
	go func() {
		defer close(out)
		for {
			select {
			case <-done:
				return
			case key, ok := <-keys:
				if !ok {
					return
				}
				before := g.Supported()
				if g.HandleReply(key) {
					if before != g.Supported() {
						select {
						case changed <- struct{}{}:
						default:
						}
					}
					continue
				}
				select {
				case out <- key:
				case <-done:
					return
				}
			}
		}
	}()
	return out, changed
}

// Draw transmits a PNG once for an unchanged key/placement. It preserves the
// cursor and never passes image commands through string width/clipping code.
// Call Clear before a full text redraw that can erase or cover this placement.
func (g *terminalGraphics) Draw(key string, img image.Image, p terminalImagePlacement) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.supported {
		return errors.New("native terminal graphics not confirmed")
	}
	if key == "" || img == nil || p.Row < 1 || p.Col < 1 || p.Columns < 1 || p.Rows < 1 {
		return errors.New("invalid terminal image placement")
	}
	if g.key == key && g.placement == p {
		return nil
	}
	bounds := img.Bounds()
	if bounds.Dx() < 1 || bounds.Dy() < 1 || bounds.Dx() > 4096 || bounds.Dy() > 4096 {
		return errors.New("terminal image dimensions exceed limit")
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, img); err != nil {
		return err
	}
	if encoded.Len() > 8<<20 {
		return errors.New("terminal image exceeds limit")
	}
	if err := g.clear(); err != nil {
		return err
	}
	data := base64.StdEncoding.EncodeToString(encoded.Bytes())
	var out strings.Builder
	fmt.Fprintf(&out, "\x1b7\x1b[%d;%dH", p.Row, p.Col)
	for offset := 0; offset < len(data); offset += 4096 {
		end := offset + 4096
		if end > len(data) {
			end = len(data)
		}
		more := 0
		if end < len(data) {
			more = 1
		}
		if offset == 0 {
			fmt.Fprintf(&out, "\x1b_Ga=T,t=d,f=100,i=%d,p=1,c=%d,r=%d,C=1,q=2,m=%d;", g.imageID, p.Columns, p.Rows, more)
		} else {
			fmt.Fprintf(&out, "\x1b_Gm=%d,q=2;", more)
		}
		out.WriteString(data[offset:end])
		out.WriteString("\x1b\\")
	}
	out.WriteString("\x1b8")
	// Remember ownership before writing: even an interrupted partial transfer
	// must receive a scoped cleanup attempt from the session's defer.
	g.key, g.placement = key, p
	if _, err := io.WriteString(g.w, out.String()); err != nil {
		return err
	}
	return nil
}

// Clear deletes only the image ID allocated by this helper, including storage.
// It is safe to call on navigation, resize, interruption and every exit path.
func (g *terminalGraphics) Clear() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.clear()
}

func (g *terminalGraphics) clear() error {
	if g.key == "" {
		return nil
	}
	_, err := fmt.Fprintf(g.w, "\x1b_Ga=d,d=I,i=%d,q=2\x1b\\", g.imageID)
	if err == nil {
		g.key = ""
	}
	return err
}

func (g *terminalGraphics) Close() error { return g.Clear() }
