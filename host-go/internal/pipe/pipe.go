// Package pipe is the local, per-user channel between the Chrome-side and Firefox-side host
// instances: a Windows named pipe (\\.\pipe\dgsc-copier-<user>, ACL = current user only) on Windows,
// a unix socket (mode 0600) elsewhere — the unix variant exists so the bridge logic is tested in CI.
package pipe

import (
	"os"
	"os/user"
	"regexp"
	"strings"
)

var unsafeChars = regexp.MustCompile(`[^A-Za-z0-9_.-]`)

// DefaultName returns the per-user endpoint name (without OS-specific prefix). DGSC_PIPE overrides it.
func DefaultName() string {
	if v := strings.TrimSpace(os.Getenv("DGSC_PIPE")); v != "" {
		return v
	}
	name := "user"
	if u, err := user.Current(); err == nil && u.Username != "" {
		name = u.Username
	}
	name = unsafeChars.ReplaceAllString(name, "_")
	if len(name) > 64 {
		name = name[:64]
	}
	return "dgsc-copier-" + name
}
