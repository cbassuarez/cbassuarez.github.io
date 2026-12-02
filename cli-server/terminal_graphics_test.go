package main

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math/rand/v2"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestTerminalInputPreservesEveryPacketBoundary(t *testing.T) {
	reply := "\x1b_Gi=123;OK\x1b\\"
	input := "é漢🙂\x1b[1;5A\x1bOQ" + reply + "q"
	want := []string{"é", "漢", "🙂", "\x1b[1;5A", "\x1bOQ", reply, "q"}
	for split := 0; split <= len(input); split++ {
		var d keyDecoder
		got := append(d.feed(input[:split]), d.feed(input[split:])...)
		got = append(got, d.finish()...)
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("split %d: got %q want %q", split, got, want)
		}
	}
	var d keyDecoder
	var got []string
	for i := range len(input) {
		got = append(got, d.feed(input[i:i+1])...)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("byte-at-a-time: %q", got)
	}
}

func TestTerminalReplyBoundariesAndRecovery(t *testing.T) {
	var d keyDecoder
	if got := d.feed("\x1b_G" + strings.Repeat("1", 20000)); len(got) != 0 {
		t.Fatalf("oversize reply leaked: %q", got)
	}
	if len(d.buf) > maxTerminalReply {
		t.Fatalf("unbounded reply buffer: %d", len(d.buf))
	}
	if got := d.feed("\x1b\\word"); strings.Join(got, "") != "word" {
		t.Fatalf("recovery after reply: %q", got)
	}
	if got := splitKeys("\x1b]11;rgb:0/0/0\x07\x1bPunknown\x1b\\\x1b_unknown\x1b\\z"); strings.Join(got, "") != "z" {
		t.Fatalf("string controls became text: %q", got)
	}
	if got := splitKeys("\x1b_Gunfinished\x03q"); !reflect.DeepEqual(got, []string{"\x03", "q"}) {
		t.Fatalf("Ctrl-C recovery: %q", got)
	}
	if got := splitKeys("\xe2\x82"); len(got) != 0 {
		t.Fatalf("truncated UTF-8 emitted: %q", got)
	}
}

func TestTerminalEscapeCanCancelWithoutAnotherKey(t *testing.T) {
	r, w := io.Pipe()
	keys := startKeys(r)
	defer r.Close()
	defer w.Close()
	go func() { _, _ = w.Write([]byte{0x1b}) }()
	select {
	case key := <-keys:
		if key != "\x1b" {
			t.Fatalf("got %q", key)
		}
	case <-time.After(500 * time.Millisecond):
		t.Fatal("standalone Escape did not arrive")
	}
}

func TestGraphicsRequiresMatchingCapabilityProof(t *testing.T) {
	var output bytes.Buffer
	g := newTerminalGraphics(&output)
	image := image.NewRGBA(image.Rect(0, 0, 8, 8))
	placement := terminalImagePlacement{2, 3, 12, 4}
	if err := g.Draw("image", image, placement); err == nil || output.Len() != 0 {
		t.Fatal("unconfirmed graphics were sent")
	}
	if err := g.Probe(); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(output.String(), "a=q,t=d,f=24;AAAA") || !strings.HasSuffix(output.String(), "\x1b[c") {
		t.Fatal("query is not a non-storing RGB test plus DA fence")
	}
	if !g.HandleReply(fmt.Sprintf("\x1b_Gi=%d;OK\x1b\\", g.probeID+1)) || g.Supported() {
		t.Fatal("unrelated response enabled graphics")
	}
	g.HandleReply(fmt.Sprintf("\x1b_Gi=%d;ERROR\x1b\\", g.probeID))
	if g.Supported() {
		t.Fatal("failed query enabled graphics")
	}
	if g.HandleReply("q") {
		t.Fatal("normal key swallowed")
	}
	var fallback bytes.Buffer
	f := newTerminalGraphics(&fallback)
	_ = f.Probe()
	f.HandleReply("\x1b[?62;4c")
	f.HandleReply(fmt.Sprintf("\x1b_Gi=%d;OK\x1b\\", f.probeID))
	if f.Supported() {
		t.Fatal("late reply crossed DA fence")
	}
}

func TestGraphicsReplyFilterKeepsCompositionClean(t *testing.T) {
	g := newTerminalGraphics(io.Discard)
	_ = g.Probe()
	input := make(chan string, 5)
	done := make(chan struct{})
	defer close(done)
	keys, changed := g.FilterKeys(input, done)
	input <- fmt.Sprintf("\x1b_Gi=%d;OK\x1b\\", g.probeID)
	input <- "\x1b[?62;4c"
	input <- "h"
	input <- "i"
	close(input)
	var text strings.Builder
	for key := range keys {
		text.WriteString(key)
	}
	if text.String() != "hi" {
		t.Fatalf("reply reached composer: %q", text.String())
	}
	select {
	case <-changed:
	default:
		t.Fatal("renderer was not notified")
	}
	if !g.Supported() {
		t.Fatal("query proof was not retained")
	}
}

func TestGraphicsPNGChunksAndScopedLifecycle(t *testing.T) {
	var output bytes.Buffer
	g := newTerminalGraphics(&output)
	_ = g.Probe()
	g.HandleReply(fmt.Sprintf("\x1b_Gi=%d;OK\x1b\\", g.probeID))
	output.Reset()
	img := image.NewRGBA(image.Rect(0, 0, 192, 128))
	random := rand.New(rand.NewPCG(1, 2))
	for y := 0; y < 128; y++ {
		for x := 0; x < 192; x++ {
			img.SetRGBA(x, y, color.RGBA{byte(random.Uint32()), byte(random.Uint32()), byte(random.Uint32()), 255})
		}
	}
	p := terminalImagePlacement{3, 20, 40, 10}
	if err := g.Draw("work-photo", img, p); err != nil {
		t.Fatal(err)
	}
	first := output.String()
	if !strings.HasPrefix(first, "\x1b7\x1b[3;20H\x1b_Ga=T,") || !strings.HasSuffix(first, "\x1b8") {
		t.Fatal("image did not preserve cursor or placement")
	}
	var payload strings.Builder
	chunks := strings.Split(first, "\x1b_G")[1:]
	if len(chunks) < 2 {
		t.Fatal("fixture did not exercise chunking")
	}
	for i, chunk := range chunks {
		control, body, ok := strings.Cut(chunk, ";")
		if !ok {
			t.Fatal("missing data delimiter")
		}
		body, _, _ = strings.Cut(body, "\x1b\\")
		if len(body) > 4096 || (i < len(chunks)-1 && len(body)%4 != 0) {
			t.Fatalf("invalid chunk size %d", len(body))
		}
		if !strings.Contains(control, "q=2") {
			t.Fatal("unsuppressed transfer response")
		}
		if i > 0 && (strings.Contains(control, "i=") || strings.Contains(control, "a=")) {
			t.Fatal("continuation repeats non-chunk fields")
		}
		payload.WriteString(body)
	}
	raw, err := base64.StdEncoding.DecodeString(payload.String())
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := png.Decode(bytes.NewReader(raw))
	if err != nil || decoded.Bounds() != img.Bounds() {
		t.Fatalf("transmitted PNG failed roundtrip: %v", err)
	}
	output.Reset()
	if err := g.Draw("work-photo", img, p); err != nil || output.Len() != 0 {
		t.Fatal("unchanged image retransmitted")
	}
	if err := g.Close(); err != nil {
		t.Fatal(err)
	}
	want := fmt.Sprintf("\x1b_Ga=d,d=I,i=%d,q=2\x1b\\", g.imageID)
	if output.String() != want {
		t.Fatalf("cleanup was not scoped to owned image: %q", output.String())
	}
	output.Reset()
	_ = g.Close()
	if output.Len() != 0 {
		t.Fatal("cleanup was not idempotent")
	}
}
