//go:build windows

package pipe

import (
	"net"
	"time"

	winio "github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

func path(name string) string { return `\\.\pipe\` + name }

func currentUserSID() (string, error) {
	tok := windows.GetCurrentProcessToken()
	u, err := tok.GetTokenUser()
	if err != nil {
		return "", err
	}
	return u.User.Sid.String(), nil
}

// Listen creates the pipe server. The DACL grants access to the current user only; go-winio opens the
// first instance with FILE_FLAG_FIRST_PIPE_INSTANCE, so a second Listen on the same name fails and
// the caller dials instead.
func Listen(name string) (net.Listener, error) {
	sid, err := currentUserSID()
	if err != nil {
		return nil, err
	}
	return winio.ListenPipe(path(name), &winio.PipeConfig{SecurityDescriptor: "D:P(A;;GA;;;" + sid + ")"})
}

// Dial connects to an existing pipe server.
func Dial(name string, timeout time.Duration) (net.Conn, error) {
	return winio.DialPipe(path(name), &timeout)
}

// StillOwned: a Windows pipe name cannot be taken over while this server holds its first instance.
func StillOwned(net.Listener) bool { return true }
