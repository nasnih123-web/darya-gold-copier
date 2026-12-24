//go:build !windows

package bridge

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// shortPipe: a unix-socket path in a fresh temp dir (sun_path is limited to ~104 bytes).
func shortPipe(t *testing.T) string {
	d, err := os.MkdirTemp("", "dg")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(d) })
	return filepath.Join(d, "p.sock")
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
