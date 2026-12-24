package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/auth"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/pipe"
)

// runDiag prints everything the owner can send us. No secret is printed: the pairing key appears only as
// its 9-character fingerprint; the log tails contain no key and no trade bodies.
func runDiag(out io.Writer) {
	w := func(format string, a ...any) { fmt.Fprintf(out, format+"\n", a...) }
	w("DaryaGold Smart Copier — dgsc-host --diag")
	w("version: %s   os: %s/%s   time: %s", Version, runtime.GOOS, runtime.GOARCH, time.Now().Format(time.RFC3339))
	exe, _ := os.Executable()
	w("exe: %s", exe)
	w("%s", userFacts())
	w("process: %s", processFacts())
	name := pipe.DefaultName()
	w("── pipe ──")
	w("pipe: %s   (name from: %s)", pipe.Path(name), pipe.NameSource())
	if v := os.Getenv("DGSC_PIPE"); v != "" {
		w("WARNING: DGSC_PIPE is set (%q) — both browsers must see the same value; normally it should not be set", v)
	}
	present, detail := pipe.Probe(name)
	w("pipe server present: %v — %s", present, detail)
	w("── pairing key ──")
	kp := keyPath()
	if k, err := auth.LoadKey(kp); err != nil {
		w("key: %s — NOT USABLE: %v", kp, err)
	} else {
		w("key: %s — fingerprint %s (both extensions must show this code)", kp, auth.Fingerprint(k))
	}
	if la := os.Getenv("LOCALAPPDATA"); la != "" {
		inst := filepath.Join(la, "DGSC", "pairing.key")
		if !strings.EqualFold(inst, kp) {
			if k, err := auth.LoadKey(inst); err == nil {
				w("installed key: %s — fingerprint %s", inst, auth.Fingerprint(k))
			} else {
				w("installed key: %s — %v", inst, err)
			}
		}
	}
	diagPlatform(w)
	w("── logs (%s) ──", logDir())
	for _, role := range []string{"master", "slave"} {
		p := logPath(role)
		st, err := os.Stat(p)
		if err != nil {
			w("%s: (none)", p)
			continue
		}
		w("%s (%d bytes, modified %s) — last 60 lines:", p, st.Size(), st.ModTime().Format(time.RFC3339))
		for _, l := range tail(p, 60) {
			w("  %s", l)
		}
	}
}

func tail(path string, n int) []string {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	if st, err := f.Stat(); err == nil && st.Size() > 256*1024 {
		_, _ = f.Seek(st.Size()-256*1024, io.SeekStart)
	}
	var lines []string
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		lines = append(lines, sc.Text())
		if len(lines) > n {
			lines = lines[1:]
		}
	}
	return lines
}
