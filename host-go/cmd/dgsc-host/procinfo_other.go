//go:build !windows

package main

import (
	"fmt"
	"os"
)

func processFacts() string { return fmt.Sprintf("uid=%d ppid=%d", os.Getuid(), os.Getppid()) }

func userFacts() string {
	return "user=" + os.Getenv("USER")
}

func diagPlatform(w func(format string, a ...any)) {
	w("registry: (not Windows — no Native Messaging registry entries to show)")
}
