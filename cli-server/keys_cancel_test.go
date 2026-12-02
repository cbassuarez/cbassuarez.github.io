package main

import (
	"io"
	"sync/atomic"
	"testing"
	"time"
)

type floodKeyReader struct {
	reads atomic.Int32
}

func (r *floodKeyReader) Read(p []byte) (int, error) {
	r.reads.Add(1)
	for i := range p {
		p[i] = 'a'
	}
	return len(p), nil
}

func TestKeyFloodCancellationClosesBothForwarders(t *testing.T) {
	reader := &floodKeyReader{}
	done := make(chan struct{})
	keys := startKeys(reader, done)
	deadline := time.Now().Add(time.Second)
	for len(keys) < cap(keys) && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if len(keys) != cap(keys) {
		close(done)
		t.Fatal("fixture did not fill the output buffer")
	}
	close(done)
	closed := make(chan struct{})
	go func() {
		for range keys {
		}
		close(closed)
	}()
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("decoder remained blocked sending keys after cancellation")
	}

	// Exercise the upstream channel independently without any receiver. Closing
	// this result channel proves its reader-to-decoder forwarder has returned.
	upstreamReader := &floodKeyReader{}
	upstreamDone := make(chan struct{})
	reads := readKeyChunks(upstreamReader, upstreamDone)
	deadline = time.Now().Add(time.Second)
	for upstreamReader.reads.Load() < 2 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if upstreamReader.reads.Load() < 2 {
		close(upstreamDone)
		t.Fatal("fixture did not block upstream forwarding")
	}
	close(upstreamDone)
	closed = make(chan struct{})
	go func() {
		for range reads {
		}
		close(closed)
	}()
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("reader forwarder remained blocked after cancellation")
	}
}

func TestKeyCancellationDoesNotOwnOrWaitForReader(t *testing.T) {
	r, w := io.Pipe()
	done := make(chan struct{})
	keys := startKeys(r, done)
	close(done)
	select {
	case _, ok := <-keys:
		if ok {
			t.Fatal("unexpected key")
		}
	case <-time.After(time.Second):
		t.Fatal("decoder waited for blocked Read during cancellation")
	}
	// The caller still owns the pipe. In production the session's EOF releases
	// its blocked Read; here the test owner closes it explicitly.
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := r.Close(); err != nil {
		t.Fatal(err)
	}
}
