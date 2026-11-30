package main

// One keystroke reader per terminal session. The TUI, String and message
// writing all take keys from this channel, so nothing is left blocked on a
// read that would swallow the next key after one of them finishes.

import (
	"io"
	"unicode/utf8"
)

// startKeys reads the session and sends one key at a time: a rune, or a whole
// escape sequence (arrows, page keys). The channel closes when the session ends.
func startKeys(r io.Reader) <-chan string {
	ch := make(chan string, 64)
	go func() {
		defer close(ch)
		buf := make([]byte, 256)
		for {
			n, err := r.Read(buf)
			for _, k := range splitKeys(string(buf[:n])) {
				ch <- k
			}
			if err != nil {
				return
			}
		}
	}()
	return ch
}

// splitKeys breaks a chunk into keys. "\x1b[A" stays one key; "abc" is three.
func splitKeys(chunk string) []string {
	var keys []string
	for i := 0; i < len(chunk); {
		if chunk[i] == 0x1b && i+1 < len(chunk) && (chunk[i+1] == '[' || chunk[i+1] == 'O') {
			j := i + 2
			for j < len(chunk) && (chunk[j] < 0x40 || chunk[j] > 0x7e) {
				j++
			}
			if j < len(chunk) {
				j++
			}
			keys = append(keys, chunk[i:j])
			i = j
			continue
		}
		_, size := utf8.DecodeRuneInString(chunk[i:])
		keys = append(keys, chunk[i:i+size])
		i += size
	}
	return keys
}
