package main

import (
	"testing"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/bridge"
)

func TestRoleFromArgs(t *testing.T) {
	cases := []struct {
		args []string
		role bridge.Role
		ok   bool
	}{
		{[]string{"chrome-extension://abcdefghijklmnopabcdefghijklmnop/", "--parent-window=0"}, bridge.Master, true},
		{[]string{`C:\Users\u\AppData\Local\DGSC\ir.dgsc.copier_host.firefox.json`, "darya-gold-copier@local"}, bridge.Slave, true},
		{[]string{"--role=SLAVE"}, bridge.Slave, true},
		{[]string{"--role=ADMIN"}, "", false},
		{[]string{"darya-gold-bot@local"}, "", false},
		{nil, "", false},
	}
	for _, c := range cases {
		r, ok := roleFromArgs(c.args)
		if r != c.role || ok != c.ok {
			t.Errorf("%v ⇒ %q %v, want %q %v", c.args, r, ok, c.role, c.ok)
		}
	}
}
