package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Diagnostic log: %LOCALAPPDATA%\DaryaGoldCopier\logs\host-<role>.log (DGSC_LOG_DIR overrides), rotated to
// .log.1 at 512 KiB. It records start-up facts, the pipe name, listen/dial results with Windows error
// codes, handshake failure reasons and peer up/down — never the pairing key (only its 9-char
// fingerprint) and never message bodies (the bridge does not log them).
const logMaxBytes = 512 * 1024

func logDir() string {
	if v := strings.TrimSpace(os.Getenv("DGSC_LOG_DIR")); v != "" {
		return v
	}
	if v := os.Getenv("LOCALAPPDATA"); v != "" {
		return filepath.Join(v, "DaryaGoldCopier", "logs")
	}
	if d, err := os.UserCacheDir(); err == nil {
		return filepath.Join(d, "DaryaGoldCopier", "logs")
	}
	return filepath.Join(os.TempDir(), "DaryaGoldCopier", "logs")
}

func logPath(role string) string {
	return filepath.Join(logDir(), "host-"+strings.ToLower(role)+".log")
}

type rotatingLog struct {
	mu   sync.Mutex
	path string
	f    *os.File
	size int64
	tag  string
}

func openRotatingLog(path, tag string) (*rotatingLog, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	r := &rotatingLog{path: path, tag: tag}
	if st, err := os.Stat(path); err == nil && st.Size() >= logMaxBytes {
		r.rotate()
	}
	return r, r.open()
}

func (r *rotatingLog) open() error {
	f, err := os.OpenFile(r.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	st, _ := f.Stat()
	r.f = f
	if st != nil {
		r.size = st.Size()
	}
	return nil
}

func (r *rotatingLog) rotate() {
	if r.f != nil {
		r.f.Close()
		r.f = nil
	}
	_ = os.Remove(r.path + ".1")
	_ = os.Rename(r.path, r.path+".1") // may fail while another instance of the same role has it open; we keep appending then
}

// Printf writes one line: "2026-12-24 15:47:04.123 [pid 1234 MASTER] text".
func (r *rotatingLog) Printf(format string, a ...any) {
	line := fmt.Sprintf("%s [pid %d %s] %s\n", time.Now().Format("2006-01-02 15:04:05.000"), os.Getpid(), r.tag, fmt.Sprintf(format, a...))
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.f == nil {
		return
	}
	if r.size+int64(len(line)) > logMaxBytes {
		r.rotate()
		if r.open() != nil {
			return
		}
	}
	n, _ := io.WriteString(r.f, line)
	r.size += int64(n)
}

func (r *rotatingLog) Close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.f != nil {
		r.f.Close()
		r.f = nil
	}
}
