// Package bridge is one host instance: it speaks Native Messaging with its browser on stdio and keeps
// an authenticated link to the other instance over the local pipe.
//
//	Chrome ext ⇄ stdio ⇄ host(MASTER) ⇄ pipe (HMAC) ⇄ host(SLAVE) ⇄ stdio ⇄ Firefox ext
//
// Rules enforced here (not only in the extensions):
//   - One-way: a MASTER instance only sends body kinds cmd/ctl/hb; a SLAVE instance only ack/status/hb.
//     The same table is applied to frames received from the peer, so the Firefox side can never push a
//     trade command to Chrome even with a modified extension.
//   - Pairing: both instances read the same 32-byte key (written by the installer). The handshake is a
//     mutual challenge-response bound to fresh nonces and session ids; each data frame carries an
//     HMAC-SHA256 over (sid, seq, ts, body); seq must increase and ts must be within the window.
//   - Stateless: the host stores nothing; it stamps tHostIn/tHostOut and forwards.
package bridge

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"sync"
	"time"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/auth"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/nm"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/pipe"
)

type Role string

const (
	Master Role = "MASTER"
	Slave  Role = "SLAVE"
)

func (r Role) Valid() bool { return r == Master || r == Slave }

// AllowedKinds is the one-way table: which body kinds each role may originate.
var AllowedKinds = map[Role]map[string]bool{
	Master: {"cmd": true, "ctl": true, "hb": true},
	Slave:  {"ack": true, "status": true, "hb": true},
}

type Config struct {
	Role             Role
	Key              []byte // nil ⇒ no pairing key: the host answers hello/ping but never links
	KeyError         string
	PipeName         string
	Window           time.Duration
	HandshakeTimeout time.Duration
	RetryDelay       time.Duration
	Version          string
	Now              func() time.Time
	Logf             func(format string, args ...any)
}

type peer struct {
	conn   net.Conn
	w      *nm.Writer
	role   Role
	replay auth.Replay
}

type Host struct {
	cfg    Config
	out    *nm.Writer
	sid    string
	mu     sync.Mutex
	peer   *peer
	seq    uint64
	lis    net.Listener
	closed chan struct{}
	once   sync.Once
}

func New(cfg Config, stdout io.Writer) *Host {
	if cfg.Window == 0 {
		cfg.Window = 30 * time.Second
	}
	if cfg.HandshakeTimeout == 0 {
		cfg.HandshakeTimeout = 3 * time.Second
	}
	if cfg.RetryDelay == 0 {
		cfg.RetryDelay = 500 * time.Millisecond
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Logf == nil {
		cfg.Logf = func(string, ...any) {}
	}
	if cfg.PipeName == "" {
		cfg.PipeName = pipe.DefaultName()
	}
	return &Host{cfg: cfg, out: nm.NewWriter(stdout), sid: auth.NewNonce(), closed: make(chan struct{})}
}

func (h *Host) nowMs() int64 { return h.cfg.Now().UnixMilli() }

// Run reads browser frames until stdin ends (the browser closed the port), then shuts down.
func (h *Host) Run(stdin io.Reader) error {
	if h.cfg.Key != nil {
		go h.linkLoop()
	}
	for {
		raw, err := nm.ReadFrame(stdin)
		if err != nil {
			h.Close()
			if errors.Is(err, io.EOF) {
				return nil
			}
			return err
		}
		h.handleBrowser(raw)
	}
}

func (h *Host) Close() {
	h.once.Do(func() {
		close(h.closed)
		h.mu.Lock()
		if h.lis != nil {
			h.lis.Close()
		}
		if h.peer != nil {
			h.peer.conn.Close()
		}
		h.mu.Unlock()
	})
}

func (h *Host) isClosed() bool {
	select {
	case <-h.closed:
		return true
	default:
		return false
	}
}

// ── browser side ──

type browserMsg struct {
	Type string          `json:"type"`
	Ref  json.RawMessage `json:"ref,omitempty"`
	T    *float64        `json:"t,omitempty"`
	Body json.RawMessage `json:"body,omitempty"`
}

func (h *Host) emit(v any) {
	if err := h.out.Write(v); err != nil {
		h.cfg.Logf("stdout write failed: %v", err)
	}
}

func (h *Host) status(typ string, t *float64) map[string]any {
	h.mu.Lock()
	up := h.peer != nil
	h.mu.Unlock()
	m := map[string]any{"type": typ, "hostTime": h.nowMs(), "version": h.cfg.Version, "role": h.cfg.Role, "peer": "down"}
	if t != nil {
		m["t"] = *t
	}
	if up {
		m["peer"] = "up"
	}
	if h.cfg.Key != nil {
		m["pairing"] = auth.Fingerprint(h.cfg.Key)
	} else {
		m["pairingError"] = h.cfg.KeyError
	}
	return m
}

func bodyKind(body json.RawMessage) (string, bool) {
	var b struct {
		Kind string `json:"kind"`
	}
	if len(body) == 0 || body[0] != '{' || json.Unmarshal(body, &b) != nil || b.Kind == "" {
		return "", false
	}
	return b.Kind, true
}

func (h *Host) handleBrowser(raw []byte) {
	var m browserMsg
	if err := json.Unmarshal(raw, &m); err != nil {
		h.emit(map[string]any{"type": "error", "error": "MALFORMED"})
		return
	}
	reply := func(v map[string]any) {
		if len(m.Ref) > 0 {
			v["ref"] = m.Ref
		}
		h.emit(v)
	}
	switch m.Type {
	case "hello", "ping":
		typ := "pong"
		if m.Type == "hello" {
			typ = "hello"
		}
		reply(h.status(typ, m.T))
	case "send":
		kind, ok := bodyKind(m.Body)
		if !ok {
			reply(map[string]any{"type": "error", "error": "MALFORMED_BODY"})
			return
		}
		if !AllowedKinds[h.cfg.Role][kind] {
			reply(map[string]any{"type": "error", "error": "DIRECTION", "kind": kind})
			return
		}
		ts, err := h.sendToPeer(m.Body)
		if err != nil {
			reply(map[string]any{"type": "error", "error": err.Error()})
			return
		}
		reply(map[string]any{"type": "sent", "tHostIn": ts})
	default:
		reply(map[string]any{"type": "error", "error": "UNSUPPORTED", "got": m.Type})
	}
}

var errNoPeer = errors.New("NO_PEER")

func (h *Host) sendToPeer(body json.RawMessage) (int64, error) {
	var compact bytes.Buffer
	if err := json.Compact(&compact, body); err != nil {
		return 0, errors.New("MALFORMED_BODY")
	}
	b := compact.Bytes()
	h.mu.Lock()
	p := h.peer
	if p == nil {
		h.mu.Unlock()
		return 0, errNoPeer
	}
	h.seq++
	seq := h.seq
	h.mu.Unlock()
	ts := h.nowMs()
	f := pipeFrame{T: "data", Sid: h.sid, Seq: seq, Ts: ts, Body: b, Mac: auth.DataMAC(h.cfg.Key, h.sid, seq, ts, b)}
	if err := p.w.Write(f); err != nil {
		p.conn.Close()
		return 0, errNoPeer
	}
	return ts, nil
}

// ── pipe side ──

type pipeFrame struct {
	T     string          `json:"t"`
	V     int             `json:"v,omitempty"`
	Role  Role            `json:"role,omitempty"`
	Sid   string          `json:"sid,omitempty"`
	Nonce string          `json:"nonce,omitempty"`
	Proof string          `json:"proof,omitempty"`
	Seq   uint64          `json:"seq,omitempty"`
	Ts    int64           `json:"ts,omitempty"`
	Body  json.RawMessage `json:"body,omitempty"`
	Mac   string          `json:"mac,omitempty"`
}

func (h *Host) linkLoop() {
	for !h.isClosed() {
		if conn, err := pipe.Dial(h.cfg.PipeName, 300*time.Millisecond); err == nil {
			h.servePeer(conn) // blocks until the link drops
			continue
		}
		l, err := pipe.Listen(h.cfg.PipeName)
		if err != nil {
			select {
			case <-h.closed:
				return
			case <-time.After(h.cfg.RetryDelay):
			}
			continue
		}
		h.mu.Lock()
		if h.isClosed() {
			h.mu.Unlock()
			l.Close()
			return
		}
		h.lis = l
		h.mu.Unlock()
		h.cfg.Logf("pipe server listening (%s)", h.cfg.Role)
		stopWatch := make(chan struct{})
		go func() {
			// Split-brain guard: if another instance replaced our endpoint, close and go back to dialing.
			t := time.NewTicker(500 * time.Millisecond)
			defer t.Stop()
			for {
				select {
				case <-stopWatch:
					return
				case <-h.closed:
					return
				case <-t.C:
					if !pipe.StillOwned(l) {
						h.cfg.Logf("pipe endpoint taken over; reconnecting as client")
						l.Close()
						return
					}
				}
			}
		}()
		for {
			conn, err := l.Accept()
			if err != nil {
				break
			}
			go h.servePeer(conn)
		}
		close(stopWatch)
		h.mu.Lock()
		h.lis = nil
		h.mu.Unlock()
	}
}

var errHandshake = errors.New("handshake failed")

func (h *Host) handshake(conn net.Conn) (*peer, error) {
	_ = conn.SetDeadline(h.cfg.Now().Add(h.cfg.HandshakeTimeout))
	w := nm.NewWriter(conn)
	nonce := auth.NewNonce()
	if err := w.Write(pipeFrame{T: "hello", V: 1, Role: h.cfg.Role, Sid: h.sid, Nonce: nonce}); err != nil {
		return nil, err
	}
	var hello pipeFrame
	raw, err := nm.ReadFrame(conn)
	if err != nil || json.Unmarshal(raw, &hello) != nil {
		return nil, errHandshake
	}
	if hello.T != "hello" || hello.V != 1 || !hello.Role.Valid() || hello.Role == h.cfg.Role || len(hello.Sid) != 32 || len(hello.Nonce) != 32 || hello.Sid == h.sid {
		return nil, errHandshake
	}
	if err := w.Write(pipeFrame{T: "auth", Proof: auth.HandshakeProof(h.cfg.Key, string(h.cfg.Role), h.sid, hello.Nonce, hello.Sid)}); err != nil {
		return nil, err
	}
	var a pipeFrame
	raw, err = nm.ReadFrame(conn)
	if err != nil || json.Unmarshal(raw, &a) != nil || a.T != "auth" {
		return nil, errHandshake
	}
	if !auth.CheckHandshakeProof(h.cfg.Key, a.Proof, string(hello.Role), hello.Sid, nonce, h.sid) {
		return nil, errHandshake
	}
	_ = conn.SetDeadline(time.Time{})
	return &peer{conn: conn, w: w, role: hello.Role, replay: auth.Replay{Sid: hello.Sid, Window: h.cfg.Window}}, nil
}

func (h *Host) servePeer(conn net.Conn) {
	p, err := h.handshake(conn)
	if err != nil {
		h.cfg.Logf("peer handshake rejected: %v", err)
		conn.Close()
		return
	}
	h.mu.Lock()
	if h.isClosed() {
		h.mu.Unlock()
		conn.Close()
		return
	}
	old := h.peer
	h.peer = p
	h.mu.Unlock()
	if old != nil {
		old.conn.Close()
	}
	h.emit(map[string]any{"type": "peer", "status": "up", "peerRole": p.role})
	for {
		raw, err := nm.ReadFrame(conn)
		if err != nil {
			break
		}
		var f pipeFrame
		if json.Unmarshal(raw, &f) != nil || f.T != "data" {
			continue
		}
		if r := p.replay.Accept(h.cfg.Key, f.Sid, f.Seq, f.Ts, f.Body, f.Mac, h.cfg.Now()); r != auth.RejectNone {
			h.emit(map[string]any{"type": "error", "error": "PIPE_REJECT", "reason": string(r)})
			continue
		}
		kind, ok := bodyKind(f.Body)
		if !ok || !AllowedKinds[p.role][kind] {
			h.emit(map[string]any{"type": "error", "error": "PIPE_DIRECTION", "kind": kind})
			continue
		}
		h.emit(map[string]any{"type": "deliver", "body": f.Body, "tHostIn": f.Ts, "tHostOut": h.nowMs()})
	}
	conn.Close()
	h.mu.Lock()
	current := h.peer == p
	if current {
		h.peer = nil
	}
	h.mu.Unlock()
	if current && !h.isClosed() {
		h.emit(map[string]any{"type": "peer", "status": "down"})
	}
}
