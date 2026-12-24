package auth

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var key = []byte("0123456789abcdef0123456789abcdef")

func TestParseKey(t *testing.T) {
	if _, err := ParseKey(strings.Repeat("ab", 32) + "\r\n"); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "abc", strings.Repeat("zz", 32), strings.Repeat("ab", 31)} {
		if _, err := ParseKey(bad); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
}

func TestGenerateKeyFileNeverOverwrites(t *testing.T) {
	p := filepath.Join(t.TempDir(), "pairing.key")
	created, err := GenerateKeyFile(p)
	if err != nil || !created {
		t.Fatalf("create: %v %v", created, err)
	}
	k1, err := LoadKey(p)
	if err != nil || len(k1) != KeyBytes {
		t.Fatalf("load: %v", err)
	}
	created, err = GenerateKeyFile(p)
	if err != nil || created {
		t.Fatalf("second call must not overwrite: %v %v", created, err)
	}
	k2, _ := LoadKey(p)
	if string(k1) != string(k2) {
		t.Fatal("key changed")
	}
	if st, _ := os.Stat(p); st.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Fatalf("key file too permissive: %v", st.Mode())
	}
}

func TestFingerprintStableAndShort(t *testing.T) {
	a, b := Fingerprint(key), Fingerprint(key)
	if a != b || len(a) != 9 || a[4] != '-' {
		t.Fatalf("bad fingerprint %q", a)
	}
	if Fingerprint([]byte("another-key-another-key-another!")) == a {
		t.Fatal("collision on different keys")
	}
}

func TestHandshakeProofBinding(t *testing.T) {
	p := HandshakeProof(key, "MASTER", "sidA", "nonceB", "sidB")
	if !CheckHandshakeProof(key, p, "MASTER", "sidA", "nonceB", "sidB") {
		t.Fatal("valid proof rejected")
	}
	cases := [][5]string{
		{"SLAVE", "sidA", "nonceB", "sidB"},
		{"MASTER", "sidX", "nonceB", "sidB"},
		{"MASTER", "sidA", "nonceX", "sidB"},
		{"MASTER", "sidA", "nonceB", "sidX"},
	}
	for _, c := range cases {
		if CheckHandshakeProof(key, p, c[0], c[1], c[2], c[3]) {
			t.Fatalf("proof accepted for %v", c)
		}
	}
	if CheckHandshakeProof([]byte("wrong-key-wrong-key-wrong-key-!!"), p, "MASTER", "sidA", "nonceB", "sidB") {
		t.Fatal("proof accepted with another key")
	}
	if CheckHandshakeProof(key, "not-hex", "MASTER", "sidA", "nonceB", "sidB") {
		t.Fatal("garbage accepted")
	}
}

func TestReplayWindow(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	r := &Replay{Sid: "S", Window: 30 * time.Second}
	body := []byte(`{"kind":"cmd"}`)
	ts := now.UnixMilli()
	m1 := DataMAC(key, "S", 1, ts, body)
	if got := r.Accept(key, "S", 1, ts, body, m1, now); got != RejectNone {
		t.Fatalf("first frame rejected: %s", got)
	}
	if got := r.Accept(key, "S", 1, ts, body, m1, now); got != RejectReplay {
		t.Fatalf("replay: want REPLAY, got %q", got)
	}
	// tampered body
	if got := r.Accept(key, "S", 2, ts, []byte(`{"kind":"ack"}`), DataMAC(key, "S", 2, ts, body), now); got != RejectBadMAC {
		t.Fatalf("tamper: got %q", got)
	}
	// MAC from another key
	if got := r.Accept(key, "S", 2, ts, body, DataMAC([]byte("other-key-other-key-other-key-!!"), "S", 2, ts, body), now); got != RejectBadMAC {
		t.Fatalf("other key: got %q", got)
	}
	// other session id (valid MAC for that sid)
	if got := r.Accept(key, "T", 2, ts, body, DataMAC(key, "T", 2, ts, body), now); got != RejectSession {
		t.Fatalf("session: got %q", got)
	}
	old := now.Add(-31 * time.Second).UnixMilli()
	if got := r.Accept(key, "S", 3, old, body, DataMAC(key, "S", 3, old, body), now); got != RejectStale {
		t.Fatalf("stale: got %q", got)
	}
	fut := now.Add(31 * time.Second).UnixMilli()
	if got := r.Accept(key, "S", 4, fut, body, DataMAC(key, "S", 4, fut, body), now); got != RejectFuture {
		t.Fatalf("future: got %q", got)
	}
	// rejected frames did not advance the window; seq 2 still accepted, then 2 is a replay
	if got := r.Accept(key, "S", 2, ts, body, DataMAC(key, "S", 2, ts, body), now); got != RejectNone {
		t.Fatalf("seq 2: got %q", got)
	}
	if r.LastSeq != 2 {
		t.Fatalf("LastSeq = %d", r.LastSeq)
	}
}
