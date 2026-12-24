//go:build windows

package pipe

import (
	"errors"
	"fmt"
	"net"
	"os"
	"time"

	winio "github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

const userTagSource = "user SID (process token)"

// BufferSize is the pipe's in/out buffer quota. 0.4.0 left go-winio's default of 0: with a zero quota a
// write on a Windows named pipe stays pending until the other end reads it, so two instances that both
// write their handshake "hello" before reading block each other until the handshake timeout — the link
// never comes up (unix sockets have kernel buffers, so the linux tests could not see it).
const BufferSize = 64 * 1024

func path(name string) string { return `\\.\pipe\` + name }

// Path is the OS-level endpoint for a name.
func Path(name string) string { return path(name) }

func currentUserSID() (string, error) {
	tok := windows.GetCurrentProcessToken()
	u, err := tok.GetTokenUser()
	if err != nil {
		return "", err
	}
	return u.User.Sid.String(), nil
}

func userTag() string {
	if sid, err := currentUserSID(); err == nil && sid != "" {
		return sid
	}
	if v := os.Getenv("USERNAME"); v != "" {
		return v
	}
	return "user"
}

// Listen creates the pipe server. The DACL grants access to the current user only; go-winio creates the
// first instance with FILE_CREATE, so a second Listen on the same name fails and the caller dials instead.
func Listen(name string) (net.Listener, error) {
	sid, err := currentUserSID()
	if err != nil {
		return nil, fmt.Errorf("current user SID: %w", err)
	}
	return winio.ListenPipe(path(name), &winio.PipeConfig{
		SecurityDescriptor: "D:P(A;;GA;;;" + sid + ")",
		InputBufferSize:    BufferSize,
		OutputBufferSize:   BufferSize,
	})
}

// Dial connects to an existing pipe server (GENERIC_READ|GENERIC_WRITE, byte mode).
func Dial(name string, timeout time.Duration) (net.Conn, error) {
	return winio.DialPipe(path(name), &timeout)
}

// StillOwned: a Windows pipe name cannot be taken over while this server holds its first instance.
func StillOwned(net.Listener) bool { return true }

var errNames = map[windows.Errno]string{
	windows.ERROR_FILE_NOT_FOUND:     "ERROR_FILE_NOT_FOUND",
	windows.ERROR_ACCESS_DENIED:      "ERROR_ACCESS_DENIED",
	windows.ERROR_PIPE_BUSY:          "ERROR_PIPE_BUSY",
	windows.ERROR_ALREADY_EXISTS:     "ERROR_ALREADY_EXISTS",
	windows.ERROR_BROKEN_PIPE:        "ERROR_BROKEN_PIPE",
	windows.ERROR_NO_DATA:            "ERROR_NO_DATA",
	windows.ERROR_PIPE_NOT_CONNECTED: "ERROR_PIPE_NOT_CONNECTED",
	windows.ERROR_BAD_PATHNAME:       "ERROR_BAD_PATHNAME",
	windows.ERROR_INVALID_NAME:       "ERROR_INVALID_NAME",
	windows.ERROR_SEM_TIMEOUT:        "ERROR_SEM_TIMEOUT",
	windows.ERROR_OPERATION_ABORTED:  "ERROR_OPERATION_ABORTED",
}

// ErrDetail renders an error with its Windows error code, e.g. "open \\.\pipe\x: ... [ERROR_ACCESS_DENIED=5]".
func ErrDetail(err error) string {
	if err == nil {
		return ""
	}
	var en windows.Errno
	if errors.As(err, &en) {
		n := errNames[en]
		if n == "" {
			n = "WIN32"
		}
		return fmt.Sprintf("%v [%s=%d]", err, n, uint32(en))
	}
	if errors.Is(err, winio.ErrTimeout) {
		return err.Error() + " [TIMEOUT]"
	}
	return err.Error()
}

// Probe reports whether a server currently owns the pipe name. It checks with WaitNamedPipe (no
// connection is made, so no handshake is disturbed): ERROR_FILE_NOT_FOUND ⇒ no server.
func Probe(name string) (bool, string) {
	p, err := windows.UTF16PtrFromString(path(name))
	if err != nil {
		return false, err.Error()
	}
	err = waitNamedPipe(p, 1)
	if err == nil {
		return true, "server present, an instance is free"
	}
	var en windows.Errno
	if errors.As(err, &en) {
		switch en {
		case windows.ERROR_FILE_NOT_FOUND:
			return false, ErrDetail(err) + " (no pipe server)"
		case windows.ERROR_SEM_TIMEOUT:
			return true, ErrDetail(err) + " (server present, all instances busy)"
		}
	}
	return false, ErrDetail(err)
}

var procWaitNamedPipeW = windows.NewLazySystemDLL("kernel32.dll").NewProc("WaitNamedPipeW")

func waitNamedPipe(name *uint16, timeoutMs uint32) error {
	r, _, e := procWaitNamedPipeW.Call(uintptr(unsafePointer(name)), uintptr(timeoutMs))
	if r == 0 {
		return e
	}
	return nil
}
