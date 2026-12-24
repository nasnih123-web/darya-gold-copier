// Package pipe is the local, per-user channel between the Chrome-side and Firefox-side host
// instances: a Windows named pipe (\\.\pipe\dgsc-copier-<user SID>, ACL = current user only) on Windows,
// a unix socket (mode 0600) elsewhere — the unix variant exists so the bridge logic is tested in CI.
package pipe

import (
	"os"
	"regexp"
	"strings"
)

var unsafeChars = regexp.MustCompile(`[^A-Za-z0-9_.-]`)

// DefaultName returns the per-user endpoint name (without OS-specific prefix). DGSC_PIPE overrides it.
//
// The name is derived from the account's SID on Windows (user name elsewhere). 0.4.0 used the user
// name from os/user, which is non-ASCII for many Persian accounts (all mapped to "_") and goes through
// LookupAccountSid/profile lookups that can fail and fall back differently per process; the SID is
// read from the process token and is identical for every process of the same account.
func DefaultName() string {
	if v := strings.TrimSpace(os.Getenv("DGSC_PIPE")); v != "" {
		return v
	}
	name := unsafeChars.ReplaceAllString(userTag(), "_")
	if len(name) > 80 {
		name = name[:80]
	}
	return "dgsc-copier-" + name
}

// NameSource says where DefaultName came from (for diagnostics).
func NameSource() string {
	if strings.TrimSpace(os.Getenv("DGSC_PIPE")) != "" {
		return "DGSC_PIPE environment variable"
	}
	return userTagSource
}
