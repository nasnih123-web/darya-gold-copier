package bridge

import (
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

// net.Pipe is fully synchronous: a write blocks until the other end reads — the same behaviour as a
// Windows named pipe with a zero buffer quota (go-winio's default in 0.4.0). The 0.4.0 handshake wrote
// "hello" on both ends before reading and deadlocked until the timeout; this is the linux-side regression
// test for the owner's «مرورگر دیگر: وصل نیست».
func TestHandshakeOverUnbufferedPipe(t *testing.T) {
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	hm := New(Config{Role: Master, Key: testKey, PipeName: "unused", HandshakeTimeout: 2 * time.Second}, io.Discard)
	hs := New(Config{Role: Slave, Key: testKey, PipeName: "unused", HandshakeTimeout: 2 * time.Second}, io.Discard)
	type res struct {
		p   *peer
		err error
	}
	ch := make(chan res, 2)
	go func() { p, err := hm.handshake(a); ch <- res{p, err} }()
	go func() { p, err := hs.handshake(b); ch <- res{p, err} }()
	for i := 0; i < 2; i++ {
		select {
		case r := <-ch:
			if r.err != nil {
				t.Fatalf("handshake failed on a synchronous pipe: %v", r.err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("handshake deadlocked on a synchronous pipe")
		}
	}
}

func TestHandshakeReasonPairingMismatch(t *testing.T) {
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	other := []byte("another-key-another-key-another!")
	hm := New(Config{Role: Master, Key: testKey, PipeName: "unused"}, io.Discard)
	hs := New(Config{Role: Slave, Key: other, PipeName: "unused"}, io.Discard)
	ch := make(chan error, 1)
	go func() { _, err := hs.handshake(b); ch <- err }()
	_, err := hm.handshake(a)
	<-ch
	if err == nil || !strings.Contains(err.Error(), "PAIRING_MISMATCH") {
		t.Fatalf("want PAIRING_MISMATCH, got %v", err)
	}
}

func TestStatusQueryAndLinkInfo(t *testing.T) {
	m, s := linked(t)
	m.send(map[string]any{"type": "status", "ref": 9})
	r := m.next(t, time.Second, isType("status"))
	if r == nil || r["peer"] != "up" || r["ref"] != float64(9) {
		t.Fatalf("status: %v", r)
	}
	link, _ := r["link"].(map[string]any)
	if link == nil || link["state"] != "UP" || link["pipe"] == "" || link["peerPairing"] != r["pairing"] {
		t.Fatalf("link info: %v", r["link"])
	}
	s.stop()
	if m.next(t, 3*time.Second, peerIs("down")) == nil {
		t.Fatal("no peer down")
	}
	m.send(map[string]any{"type": "status"})
	r = m.next(t, time.Second, isType("status"))
	link, _ = r["link"].(map[string]any)
	if r["peer"] != "down" || link == nil || link["state"] == "UP" {
		t.Fatalf("status after peer left: %v", r)
	}
}

func TestSameRoleReasonVisible(t *testing.T) {
	p := shortPipe(t)
	a := start(t, Master, testKey, p)
	start(t, Master, testKey, p)
	l := a.next(t, 3*time.Second, func(m map[string]any) bool {
		li, _ := m["link"].(map[string]any)
		le, _ := li["lastError"].(string)
		return m["type"] == "link" && strings.Contains(le, "SAME_ROLE")
	})
	if l == nil {
		t.Fatal("SAME_ROLE reason not pushed to the browser")
	}
}

func TestNoKeyLinkState(t *testing.T) {
	h := start(t, Slave, nil, shortPipe(t))
	h.send(map[string]any{"type": "status"})
	r := h.next(t, time.Second, isType("status"))
	li, _ := r["link"].(map[string]any)
	if li == nil || li["state"] != "NO_KEY" || li["lastError"] != "NO_PAIRING_KEY" {
		t.Fatalf("no-key status: %v", r)
	}
}
