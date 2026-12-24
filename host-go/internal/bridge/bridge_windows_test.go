//go:build windows

package bridge

import (
	"testing"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/auth"
)

// shortPipe: a fresh real Windows named-pipe name (\\.\pipe\dgsc-test-<random>), so every bridge test above
// runs over the same go-winio named pipe the shipped host uses (CI-Windows).
func shortPipe(t *testing.T) string {
	return "dgsc-test-" + auth.NewNonce()
}
