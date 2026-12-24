package bridge

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/auth"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/nm"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/pipe"
)

var testKey = []byte("0123456789abcdef0123456789abcdef")

type tHost struct {
	h    *Host
	in   *io.PipeWriter
	msgs chan map[string]any
	done chan struct{}
	inW  *nm.Writer
}

func shortPipe(t *testing.T) string {
	d, err := os.MkdirTemp("", "dg")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(d) })
	return filepath.Join(d, "p.sock")
}

func start(t *testing.T, role Role, key []byte, pipeName string) *tHost {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	h := New(Config{Role: role, Key: key, KeyError: "NO_PAIRING_KEY", PipeName: pipeName, RetryDelay: 50 * time.Millisecond, Version: "test"}, outW)
	th := &tHost{h: h, in: inW, msgs: make(chan map[string]any, 64), done: make(chan struct{}), inW: nm.NewWriter(inW)}
	go func() {
		for {
			raw, err := nm.ReadFrame(outR)
			if err != nil {
				return
			}
			var m map[string]any
			_ = json.Unmarshal(raw, &m)
			th.msgs <- m
		}
	}()
	go func() { _ = h.Run(inR); outW.Close(); close(th.done) }()
	t.Cleanup(th.stop)
	return th
}

func (th *tHost) stop() {
	th.in.Close()
	<-th.done
}

func (th *tHost) send(v any) { _ = th.inW.Write(v) }

// next waits for the first message satisfying pred.
func (th *tHost) next(t *testing.T, d time.Duration, pred func(map[string]any) bool) map[string]any {
	t.Helper()
	deadline := time.After(d)
	for {
		select {
		case m := <-th.msgs:
			if pred(m) {
				return m
			}
		case <-deadline:
			return nil
		}
	}
}

func isType(typ string) func(map[string]any) bool {
	return func(m map[string]any) bool { return m["type"] == typ }
}
func peerIs(status string) func(map[string]any) bool {
	return func(m map[string]any) bool { return m["type"] == "peer" && m["status"] == status }
}

func linked(t *testing.T) (*tHost, *tHost) {
	p := shortPipe(t)
	m := start(t, Master, testKey, p)
	s := start(t, Slave, testKey, p)
	if m.next(t, 3*time.Second, peerIs("up")) == nil || s.next(t, 3*time.Second, peerIs("up")) == nil {
		t.Fatal("hosts did not link")
	}
	return m, s
}

func TestHelloReportsRolePairingAndPeer(t *testing.T) {
	m, _ := linked(t)
	m.send(map[string]any{"type": "hello", "t": 5})
	r := m.next(t, time.Second, isType("hello"))
	if r == nil || r["role"] != "MASTER" || r["peer"] != "up" || r["pairing"] != auth.Fingerprint(testKey) || r["t"] != float64(5) {
		t.Fatalf("bad hello %v", r)
	}
}

func TestForwardBothWays(t *testing.T) {
	m, s := linked(t)
	m.send(map[string]any{"type": "send", "ref": 7, "body": map[string]any{"kind": "cmd", "action": "OPEN_MARKET", "fa": "خرید"}})
	if r := m.next(t, time.Second, isType("sent")); r == nil || r["ref"] != float64(7) || r["tHostIn"] == nil {
		t.Fatalf("no sent ack: %v", r)
	}
	d := s.next(t, time.Second, isType("deliver"))
	if d == nil {
		t.Fatal("slave got nothing")
	}
	body := d["body"].(map[string]any)
	if body["kind"] != "cmd" || body["fa"] != "خرید" || d["tHostIn"] == nil || d["tHostOut"] == nil {
		t.Fatalf("bad deliver %v", d)
	}
	s.send(map[string]any{"type": "send", "body": map[string]any{"kind": "ack", "status": "CONFIRMED"}})
	if d := m.next(t, time.Second, isType("deliver")); d == nil || d["body"].(map[string]any)["status"] != "CONFIRMED" {
		t.Fatalf("master got %v", d)
	}
}

func TestOneWayEnforcedOnSend(t *testing.T) {
	m, s := linked(t)
	s.send(map[string]any{"type": "send", "body": map[string]any{"kind": "cmd"}})
	if r := s.next(t, time.Second, isType("error")); r == nil || r["error"] != "DIRECTION" {
		t.Fatalf("slave cmd not refused: %v", r)
	}
	m.send(map[string]any{"type": "send", "body": map[string]any{"kind": "ack"}})
	if r := m.next(t, time.Second, isType("error")); r == nil || r["error"] != "DIRECTION" {
		t.Fatalf("master ack not refused: %v", r)
	}
	m.send(map[string]any{"type": "send", "body": []int{1}})
	if r := m.next(t, time.Second, isType("error")); r == nil || r["error"] != "MALFORMED_BODY" {
		t.Fatalf("array body: %v", r)
	}
	if d := s.next(t, 300*time.Millisecond, isType("deliver")); d != nil {
		t.Fatalf("refused frame was delivered: %v", d)
	}
}

func TestNoPeer(t *testing.T) {
	m := start(t, Master, testKey, shortPipe(t))
	m.send(map[string]any{"type": "send", "ref": "a", "body": map[string]any{"kind": "cmd"}})
	if r := m.next(t, time.Second, isType("error")); r == nil || r["error"] != "NO_PEER" || r["ref"] != "a" {
		t.Fatalf("want NO_PEER, got %v", r)
	}
}

func TestWrongKeyDoesNotLink(t *testing.T) {
	p := shortPipe(t)
	m := start(t, Master, testKey, p)
	s := start(t, Slave, []byte("another-key-another-key-another!"), p)
	if r := m.next(t, 1500*time.Millisecond, peerIs("up")); r != nil {
		t.Fatal("linked with a different key")
	}
	s.send(map[string]any{"type": "ping"})
	if r := s.next(t, time.Second, isType("pong")); r == nil || r["peer"] != "down" {
		t.Fatalf("pong %v", r)
	}
}

func TestSameRoleDoesNotLink(t *testing.T) {
	p := shortPipe(t)
	a := start(t, Master, testKey, p)
	start(t, Master, testKey, p)
	if r := a.next(t, 1500*time.Millisecond, peerIs("up")); r != nil {
		t.Fatal("two masters linked")
	}
}

func TestNoKeyNeverLinks(t *testing.T) {
	h := start(t, Slave, nil, shortPipe(t))
	h.send(map[string]any{"type": "hello"})
	r := h.next(t, time.Second, isType("hello"))
	if r == nil || r["pairingError"] != "NO_PAIRING_KEY" || r["peer"] != "down" || r["pairing"] != nil {
		t.Fatalf("hello without key: %v", r)
	}
}

func TestPeerDownAndRecover(t *testing.T) {
	p := shortPipe(t)
	m := start(t, Master, testKey, p)
	s := start(t, Slave, testKey, p)
	if s.next(t, 3*time.Second, peerIs("up")) == nil {
		t.Fatal("no link")
	}
	m.stop() // Chrome closed
	if s.next(t, 3*time.Second, peerIs("down")) == nil {
		t.Fatal("slave did not see peer down")
	}
	m2 := start(t, Master, testKey, p) // Chrome reopened
	if s.next(t, 3*time.Second, peerIs("up")) == nil || m2.next(t, 3*time.Second, peerIs("up")) == nil {
		t.Fatal("no re-link")
	}
	m2.send(map[string]any{"type": "send", "body": map[string]any{"kind": "ctl", "op": "STOP"}})
	if d := s.next(t, time.Second, isType("deliver")); d == nil {
		t.Fatal("no delivery after re-link")
	}
}

// rawMaster performs a correct handshake as MASTER with the key, then returns the connection, so the
// test can send hand-made data frames (replay, wrong direction, stale, bad MAC).
func rawMaster(t *testing.T, p string) (*nm.Writer, func() (map[string]any, bool), string) {
	t.Helper()
	var conn interface {
		io.ReadWriteCloser
	}
	var err error
	for i := 0; i < 40; i++ {
		conn, err = pipe.Dial(p, 200*time.Millisecond)
		if err == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	w := nm.NewWriter(conn)
	sid, nonce := auth.NewNonce(), auth.NewNonce()
	_ = w.Write(pipeFrame{T: "hello", V: 1, Role: Master, Sid: sid, Nonce: nonce})
	raw, err := nm.ReadFrame(conn)
	if err != nil {
		t.Fatal(err)
	}
	var hello pipeFrame
	_ = json.Unmarshal(raw, &hello)
	_ = w.Write(pipeFrame{T: "auth", Proof: auth.HandshakeProof(testKey, "MASTER", sid, hello.Nonce, hello.Sid)})
	if _, err := nm.ReadFrame(conn); err != nil { // peer's auth
		t.Fatal(err)
	}
	return w, nil, sid
}

func TestPipeReplayStaleBadMacAndDirection(t *testing.T) {
	p := shortPipe(t)
	s := start(t, Slave, testKey, p)
	time.Sleep(150 * time.Millisecond) // let the slave become the pipe server
	w, _, sid := rawMaster(t, p)
	if s.next(t, 2*time.Second, peerIs("up")) == nil {
		t.Fatal("raw master not accepted")
	}
	frame := func(seq uint64, ts int64, body string) pipeFrame {
		return pipeFrame{T: "data", Sid: sid, Seq: seq, Ts: ts, Body: json.RawMessage(body), Mac: auth.DataMAC(testKey, sid, seq, ts, []byte(body))}
	}
	now := time.Now().UnixMilli()
	f1 := frame(1, now, `{"kind":"cmd","n":1}`)
	_ = w.Write(f1)
	if d := s.next(t, time.Second, isType("deliver")); d == nil {
		t.Fatal("valid frame not delivered")
	}
	_ = w.Write(f1) // replay
	if r := s.next(t, time.Second, isType("error")); r == nil || r["reason"] != "REPLAY" {
		t.Fatalf("replay: %v", r)
	}
	_ = w.Write(frame(2, now-60_000, `{"kind":"cmd"}`))
	if r := s.next(t, time.Second, isType("error")); r == nil || r["reason"] != "STALE" {
		t.Fatalf("stale: %v", r)
	}
	bad := frame(3, now, `{"kind":"cmd"}`)
	bad.Body = json.RawMessage(`{"kind":"cmd","x":1}`)
	_ = w.Write(bad)
	if r := s.next(t, time.Second, isType("error")); r == nil || r["reason"] != "BAD_MAC" {
		t.Fatalf("bad mac: %v", r)
	}
	_ = w.Write(frame(4, now, `{"kind":"ack"}`)) // a MASTER may not send ack
	if r := s.next(t, time.Second, isType("error")); r == nil || r["error"] != "PIPE_DIRECTION" {
		t.Fatalf("direction: %v", r)
	}
	_ = w.Write(frame(5, now, `{"kind":"ctl","op":"STOP"}`))
	if d := s.next(t, time.Second, isType("deliver")); d == nil {
		t.Fatal("valid frame after rejects not delivered")
	}
}

// Both browsers starting at the same instant must still link (regression: a refused probe between another
// instance's bind() and listen() once made both instances servers on different socket inodes).
func TestSimultaneousStartLinks(t *testing.T) {
	for i := 0; i < 15; i++ {
		p := shortPipe(t)
		ch := make(chan *tHost, 2)
		go func() { ch <- start(t, Master, testKey, p) }()
		go func() { ch <- start(t, Slave, testKey, p) }()
		a, b := <-ch, <-ch
		if a.next(t, 3*time.Second, peerIs("up")) == nil || b.next(t, 3*time.Second, peerIs("up")) == nil {
			t.Fatalf("iteration %d: simultaneous start did not link", i)
		}
		a.stop()
		b.stop()
	}
}

// Split brain: a second server took over the endpoint name. The first must notice, stop listening and
// connect to the new server as a client.
func TestSplitBrainRecovers(t *testing.T) {
	p := shortPipe(t)
	m := start(t, Master, testKey, p)
	time.Sleep(150 * time.Millisecond) // m is the server now
	_ = os.Remove(p)                   // simulate the stale-file race: the endpoint is replaced
	s := start(t, Slave, testKey, p)   // s finds no endpoint and becomes a server on a new inode
	if m.next(t, 4*time.Second, peerIs("up")) == nil || s.next(t, 4*time.Second, peerIs("up")) == nil {
		t.Fatal("split brain was not recovered")
	}
}
