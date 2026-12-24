// dgsc-host — Native Messaging host of DaryaGold Smart Copier (host name ir.dgsc.copier_host).
//
// Started by the browser:
//
//	Chrome : dgsc-host.exe chrome-extension://<id>/ [--parent-window=…]   ⇒ role MASTER
//	Firefox: dgsc-host.exe <path to manifest> darya-gold-copier@local       ⇒ role SLAVE
//
// Maintenance (used by install.ps1):
//
//	dgsc-host.exe --gen-key <file>       create the pairing key if it does not exist (never overwrites)
//	dgsc-host.exe --fingerprint <file>   print the key fingerprint shown in both extensions
//	dgsc-host.exe --version
//
// Nothing is logged except to stderr (the browser's log), and never message contents.
package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/auth"
	"github.com/nasnih123-web/darya-gold-copier/host-go/internal/bridge"
)

const (
	Version = "0.4.0"
	GeckoID = "darya-gold-copier@local"
)

// roleFromArgs derives the role from how the browser started us; --role=… is accepted for tests.
func roleFromArgs(args []string) (bridge.Role, bool) {
	for _, a := range args {
		switch {
		case strings.HasPrefix(a, "--role="):
			r := bridge.Role(strings.TrimPrefix(a, "--role="))
			if !r.Valid() {
				return "", false
			}
			return r, true
		case strings.HasPrefix(a, "chrome-extension://"):
			return bridge.Master, true
		case a == GeckoID:
			return bridge.Slave, true
		}
	}
	return "", false
}

func keyPath() string {
	if v := os.Getenv("DGSC_KEY_FILE"); v != "" {
		return v
	}
	exe, err := os.Executable()
	if err != nil {
		return "pairing.key"
	}
	return filepath.Join(filepath.Dir(exe), "pairing.key")
}

func main() {
	logger := log.New(os.Stderr, "dgsc-host: ", log.LstdFlags)
	args := os.Args[1:]
	if len(args) >= 1 {
		switch args[0] {
		case "--version":
			fmt.Println(Version)
			return
		case "--gen-key":
			if len(args) < 2 {
				logger.Fatal("usage: --gen-key <file>")
			}
			created, err := auth.GenerateKeyFile(args[1])
			if err != nil {
				logger.Fatalf("gen-key: %v", err)
			}
			if created {
				fmt.Println("created")
			} else {
				fmt.Println("exists")
			}
			return
		case "--fingerprint":
			if len(args) < 2 {
				logger.Fatal("usage: --fingerprint <file>")
			}
			k, err := auth.LoadKey(args[1])
			if err != nil {
				logger.Fatalf("fingerprint: %v", err)
			}
			fmt.Println(auth.Fingerprint(k))
			return
		}
	}
	role, ok := roleFromArgs(args)
	if !ok {
		logger.Fatal("unknown caller: expected a chrome-extension:// origin or the Firefox add-on id")
	}
	cfg := bridge.Config{Role: role, Version: Version, Logf: logger.Printf}
	if k, err := auth.LoadKey(keyPath()); err != nil {
		cfg.KeyError = "NO_PAIRING_KEY"
		logger.Printf("pairing key unavailable: %v", err)
	} else {
		cfg.Key = k
	}
	h := bridge.New(cfg, os.Stdout)
	if err := h.Run(os.Stdin); err != nil {
		logger.Printf("stopped: %v", err)
		os.Exit(1)
	}
}
