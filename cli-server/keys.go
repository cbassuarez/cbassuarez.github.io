package main

// One reader owns terminal input throughout the visit. It also frames terminal
// replies: a reply must never become characters in a visitor's message.

import (
	"io"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	keyEscapeWait    = 80 * time.Millisecond
	keyPartialWait   = 2 * time.Second
	maxTerminalReply = 4096
)

// startKeys preserves escape sequences and UTF-8 split across SSH packets. A
// solitary Escape has a short deadline so cancelling does not require a second
// key. Other incomplete controls expire silently, rather than leaking into text.
// A session passes its Done channel so both channel forwarders stop even if the
// application no longer consumes keys. This function never closes its reader;
// session EOF releases an underlying Read that was already blocked.
func startKeys(r io.Reader, cancellation ...<-chan struct{}) <-chan string {
	ch := make(chan string, 64)
	var done <-chan struct{}
	if len(cancellation) > 0 {
		done = cancellation[0]
	}
	reads := readKeyChunks(r, done)
	go func() {
		defer close(ch)
		var d keyDecoder
		var timer *time.Timer
		var expiry <-chan time.Time
		emit := func(keys []string) bool {
			for _, k := range keys {
				select {
				case <-done:
					return false
				default:
				}
				select {
				case ch <- k:
				case <-done:
					return false
				}
			}
			return true
		}
		defer func() {
			if timer != nil {
				timer.Stop()
			}
		}()
		for {
			select {
			case <-done:
				return
			case result, ok := <-reads:
				if !ok {
					emit(d.finish())
					return
				}
				if !emit(d.feed(result.data)) {
					return
				}
				if result.err != nil {
					emit(d.finish())
					return
				}
				if timer != nil && !timer.Stop() {
					select {
					case <-timer.C:
					default:
					}
				}
				expiry = nil
				if d.pending() {
					wait := keyPartialWait
					if d.mode == 'e' {
						wait = keyEscapeWait
					}
					if timer == nil {
						timer = time.NewTimer(wait)
					} else {
						timer.Reset(wait)
					}
					expiry = timer.C
				}
			case <-expiry:
				if !emit(d.finish()) {
					return
				}
				expiry = nil
			}
		}
	}()
	return ch
}

type keyReadResult struct {
	data string
	err  error
}

// readKeyChunks has its own cancellation boundary because the decoder can be
// blocked forwarding a full key buffer while this channel is also full.
func readKeyChunks(r io.Reader, done <-chan struct{}) <-chan keyReadResult {
	reads := make(chan keyReadResult, 1)
	go func() {
		defer close(reads)
		buf := make([]byte, 256)
		for {
			select {
			case <-done:
				return
			default:
			}
			n, err := r.Read(buf)
			select {
			case <-done:
				return
			case reads <- keyReadResult{string(buf[:n]), err}:
			}
			if err != nil {
				return
			}
		}
	}()
	return reads
}

type keyDecoder struct {
	mode       byte // e: Escape; c/s: CSI/SS3; a/o/d: APC/OSC/DCS
	buf        []byte
	utf        []byte
	overflow   bool
	lastEscape bool
}

func (d *keyDecoder) pending() bool { return d.mode != 0 || len(d.utf) != 0 }

func (d *keyDecoder) resetControl() {
	d.mode, d.overflow, d.lastEscape = 0, false, false
	d.buf = d.buf[:0]
}

func (d *keyDecoder) appendControl(b byte, max int) {
	if len(d.buf) < max {
		d.buf = append(d.buf, b)
	} else {
		d.overflow = true
	}
}

func (d *keyDecoder) feed(chunk string) []string {
	var out []string
	for i := 0; i < len(chunk); i++ {
		b := chunk[i]
		if d.mode != 0 {
			// Ctrl-C remains an escape hatch even after a truncated reply.
			if b == 3 {
				d.resetControl()
				out = append(out, "\x03")
				continue
			}
			switch d.mode {
			case 'e':
				d.buf = append(d.buf, b)
				switch b {
				case '[':
					d.mode = 'c'
				case 'O':
					d.mode = 's'
				case '_':
					d.mode = 'a'
				case ']':
					d.mode = 'o'
				case 'P':
					d.mode = 'd'
				default:
					d.resetControl()
					out = append(out, "\x1b")
					i-- // the following byte is still a normal key
				}
			case 'c', 's':
				d.appendControl(b, 64)
				if b >= 0x40 && b <= 0x7e {
					if !d.overflow {
						out = append(out, string(d.buf))
					}
					d.resetControl()
				}
			case 'a', 'o', 'd':
				d.appendControl(b, maxTerminalReply)
				if (d.lastEscape && b == '\\') || (d.mode == 'o' && b == 7) {
					// Kitty APC replies are delivered atomically for the graphics
					// owner to consume. Other string controls are never user text.
					if d.mode == 'a' && !d.overflow && strings.HasPrefix(string(d.buf), "\x1b_G") {
						out = append(out, string(d.buf))
					}
					d.resetControl()
				} else {
					d.lastEscape = b == 0x1b
				}
			}
			continue
		}
		if b == 0x1b {
			d.utf = d.utf[:0]
			d.mode, d.buf = 'e', append(d.buf[:0], b)
			continue
		}
		d.utf = append(d.utf, b)
		for len(d.utf) > 0 && utf8.FullRune(d.utf) {
			r, n := utf8.DecodeRune(d.utf)
			if r != utf8.RuneError || n > 1 {
				out = append(out, string(d.utf[:n]))
			}
			d.utf = d.utf[n:]
		}
	}
	return out
}

func (d *keyDecoder) finish() []string {
	var out []string
	if d.mode == 'e' {
		out = []string{"\x1b"}
	}
	d.resetControl()
	d.utf = d.utf[:0]
	return out
}

// splitKeys is the complete-buffer form used by tools/tests. Session input
// uses the persistent decoder above instead of interpreting each read alone.
func splitKeys(chunk string) []string {
	var d keyDecoder
	return append(d.feed(chunk), d.finish()...)
}
