package main

import (
	"os"
	"strings"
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

func TestRotatingLog(t *testing.T) {
	dir := t.TempDir()
	p := dir + "/host-master.log"
	l, err := openRotatingLog(p, "MASTER")
	if err != nil {
		t.Fatal(err)
	}
	line := strings.Repeat("x", 1000)
	for i := 0; i < 600; i++ { // ~600 KB > logMaxBytes
		l.Printf("%s", line)
	}
	l.Close()
	st, err := os.Stat(p)
	if err != nil || st.Size() > logMaxBytes {
		t.Fatalf("current log not rotated: %v %v", st, err)
	}
	if _, err := os.Stat(p + ".1"); err != nil {
		t.Fatalf("no .1 file: %v", err)
	}
}
