// Package auth: pairing key, HMAC-SHA256 per message, handshake proofs and a replay window.
//
// The pairing key is 32 random bytes written (hex) by the installer next to the exe. Both host
// instances (Chrome side and Firefox side) read the same file, so only processes running as this
// Windows user that can read the file can join the bridge. The key never leaves the host: the
// extensions only see its fingerprint (to show the user that both sides are paired the same way).
package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

const KeyBytes = 32

var ErrBadKey = errors.New("auth: pairing key must be 64 hex characters")

// ParseKey parses the hex pairing key (surrounding whitespace allowed).
func ParseKey(s string) ([]byte, error) {
	s = strings.TrimSpace(s)
	if len(s) != KeyBytes*2 {
		return nil, ErrBadKey
	}
	k, err := hex.DecodeString(s)
	if err != nil {
		return nil, ErrBadKey
	}
	return k, nil
}

// LoadKey reads and parses a key file.
func LoadKey(path string) ([]byte, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return ParseKey(string(b))
}

// GenerateKeyFile writes a new random key to path unless the file already exists (never overwrites:
// re-running the installer must not break an existing pairing).
func GenerateKeyFile(path string) (created bool, err error) {
	if _, err := os.Stat(path); err == nil {
		return false, nil
	}
	k := make([]byte, KeyBytes)
	if _, err := rand.Read(k); err != nil {
		return false, err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return false, err
	}
	defer f.Close()
	if _, err := f.WriteString(hex.EncodeToString(k) + "\n"); err != nil {
		return false, err
	}
	return true, nil
}

// Fingerprint is a short, non-secret identifier of the key (first 4 bytes of SHA-256), e.g. "3f9a-1c0d".
func Fingerprint(key []byte) string {
	h := sha256.Sum256(append([]byte("dgsc-fp-v1|"), key...))
	x := hex.EncodeToString(h[:4])
	return x[:4] + "-" + x[4:]
}

func mac(key []byte, parts ...string) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(strings.Join(parts, "|")))
	return m.Sum(nil)
}

// NewNonce returns 16 random bytes as hex.
func NewNonce() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

// HandshakeProof proves knowledge of the key, bound to the prover's role and session id and to the
// verifier's fresh nonce and session id (so a recorded handshake cannot be replayed).
func HandshakeProof(key []byte, proverRole, proverSid, verifierNonce, verifierSid string) string {
	return hex.EncodeToString(mac(key, "dgsc-auth-v1", proverRole, proverSid, verifierNonce, verifierSid))
}

// CheckHandshakeProof verifies a proof in constant time.
func CheckHandshakeProof(key []byte, proof, proverRole, proverSid, verifierNonce, verifierSid string) bool {
	got, err := hex.DecodeString(proof)
	if err != nil {
		return false
	}
	return hmac.Equal(got, mac(key, "dgsc-auth-v1", proverRole, proverSid, verifierNonce, verifierSid))
}

// DataMAC authenticates one data frame: sender session id, sequence number, timestamp and the exact body bytes.
func DataMAC(key []byte, sid string, seq uint64, tsMs int64, body []byte) string {
	return hex.EncodeToString(mac(key, "dgsc-data-v1", sid, strconv.FormatUint(seq, 10), strconv.FormatInt(tsMs, 10), string(body)))
}

// Replay tracks the last accepted sequence number of one peer session and a timestamp window.
type Replay struct {
	Sid     string
	LastSeq uint64
	Window  time.Duration
}

type RejectReason string

const (
	RejectNone    RejectReason = ""
	RejectBadMAC  RejectReason = "BAD_MAC"
	RejectSession RejectReason = "SESSION"
	RejectReplay  RejectReason = "REPLAY"
	RejectStale   RejectReason = "STALE"
	RejectFuture  RejectReason = "FUTURE"
)

// Accept checks a data frame; on success it advances LastSeq. The MAC is checked first so an attacker
// without the key cannot move the sequence window.
func (r *Replay) Accept(key []byte, sid string, seq uint64, tsMs int64, body []byte, macHex string, now time.Time) RejectReason {
	got, err := hex.DecodeString(macHex)
	if err != nil || !hmac.Equal(got, mac(key, "dgsc-data-v1", sid, strconv.FormatUint(seq, 10), strconv.FormatInt(tsMs, 10), string(body))) {
		return RejectBadMAC
	}
	if sid != r.Sid {
		return RejectSession
	}
	if seq <= r.LastSeq {
		return RejectReplay
	}
	ts := time.UnixMilli(tsMs)
	if now.Sub(ts) > r.Window {
		return RejectStale
	}
	if ts.Sub(now) > r.Window {
		return RejectFuture
	}
	r.LastSeq = seq
	return RejectNone
}

func (r RejectReason) Error() string { return fmt.Sprintf("auth: rejected (%s)", string(r)) }
