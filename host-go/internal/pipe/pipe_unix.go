//go:build !windows

package pipe

import (
	"errors"
	"fmt"
	"net"
	"os"
	"os/user"
	"path/filepath"
	"syscall"
	"time"
)

const userTagSource = "user name"

func userTag() string {
	if u, err := user.Current(); err == nil && u.Username != "" {
		return u.Username
	}
	return fmt.Sprintf("uid%d", os.Getuid())
}

// Path is the OS-level endpoint for a name.
func Path(name string) string { return path(name) }

// ErrDetail renders an error for logs/UI (Windows adds the numeric error code).
func ErrDetail(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// Probe reports whether a server currently owns the endpoint, without performing a handshake.
func Probe(name string) (bool, string) {
	c, err := net.DialTimeout("unix", path(name), 300*time.Millisecond)
	if err != nil {
		return false, ErrDetail(err)
	}
	c.Close()
	return true, "a server accepted a connection"
}

func path(name string) string {
	if filepath.IsAbs(name) {
		return name
	}
	dir := os.Getenv("XDG_RUNTIME_DIR")
	if dir == "" {
		dir = os.TempDir()
	}
	return filepath.Join(dir, name+".sock")
}

// Listen creates the unix-socket server (mode 0600). A stale socket file left by a crashed instance is
// removed only when nothing answers on it.
func Listen(name string) (net.Listener, error) {
	p := path(name)
	l, err := net.Listen("unix", p)
	if err != nil && errors.Is(err, syscall.EADDRINUSE) {
		// Probe several times: another instance may be between bind() and listen() (a single refused
		// connect there once made both instances servers on different inodes — found by CI).
		for i := 0; i < 5; i++ {
			if c, derr := net.DialTimeout("unix", p, 200*time.Millisecond); derr == nil {
				c.Close()
				return nil, err // a live server owns it
			}
			time.Sleep(40 * time.Millisecond)
		}
		_ = os.Remove(p)
		l, err = net.Listen("unix", p)
	}
	if err != nil {
		return nil, err
	}
	if err := os.Chmod(p, 0o600); err != nil {
		l.Close()
		return nil, err
	}
	st, err := os.Stat(p)
	if err != nil {
		l.Close()
		return nil, err
	}
	// Go unlinks the socket path on Close by default; that would delete another instance's endpoint after a
	// takeover. We unlink only while the path is still ours (see Close).
	if ul, ok := l.(*net.UnixListener); ok {
		ul.SetUnlinkOnClose(false)
	}
	return &ownedListener{Listener: l, path: p, info: st}, nil
}

func (o *ownedListener) Close() error {
	if StillOwned(o) {
		_ = os.Remove(o.path)
	}
	return o.Listener.Close()
}

// ownedListener remembers which socket file it created, so a server whose file was replaced by another
// instance (split brain) can notice and step back to dialing.
type ownedListener struct {
	net.Listener
	path string
	info os.FileInfo
}

// StillOwned reports whether the endpoint name still refers to this listener.
func StillOwned(l net.Listener) bool {
	ol, ok := l.(*ownedListener)
	if !ok {
		return true
	}
	st, err := os.Stat(ol.path)
	return err == nil && os.SameFile(st, ol.info)
}

// Dial connects to an existing server.
func Dial(name string, timeout time.Duration) (net.Conn, error) {
	return net.DialTimeout("unix", path(name), timeout)
}
