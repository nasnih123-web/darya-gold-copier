//go:build !windows

package pipe

import (
	"errors"
	"net"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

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
		if c, derr := net.DialTimeout("unix", p, 200*time.Millisecond); derr == nil {
			c.Close()
			return nil, err // a live server owns it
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
	return l, nil
}

// Dial connects to an existing server.
func Dial(name string, timeout time.Duration) (net.Conn, error) {
	return net.DialTimeout("unix", path(name), timeout)
}
