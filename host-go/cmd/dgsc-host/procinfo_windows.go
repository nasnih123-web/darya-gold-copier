//go:build windows

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var procIsProcessInJob = windows.NewLazySystemDLL("kernel32.dll").NewProc("IsProcessInJob")

func integrityLevel() string {
	tok := windows.GetCurrentProcessToken()
	var n uint32
	_ = windows.GetTokenInformation(tok, windows.TokenIntegrityLevel, nil, 0, &n)
	if n == 0 {
		return "?"
	}
	buf := make([]byte, n)
	if err := windows.GetTokenInformation(tok, windows.TokenIntegrityLevel, &buf[0], n, &n); err != nil {
		return "?"
	}
	label := (*windows.Tokenmandatorylabel)(unsafe.Pointer(&buf[0]))
	sid := label.Label.Sid
	rid := sid.SubAuthority(uint32(sid.SubAuthorityCount()) - 1)
	name := map[uint32]string{0x1000: "Low", 0x2000: "Medium", 0x2100: "Medium+", 0x3000: "High", 0x4000: "System", 0: "Untrusted"}[rid]
	return fmt.Sprintf("%s(0x%x)", name, rid)
}

func inJob() string {
	var b int32
	r, _, _ := procIsProcessInJob.Call(uintptr(windows.CurrentProcess()), 0, uintptr(unsafe.Pointer(&b)))
	if r == 0 {
		return "?"
	}
	return fmt.Sprint(b != 0)
}

// processFacts: the things that differ between a Chrome-started and a Firefox-started host (session,
// integrity level, job object, elevation, parent process).
func processFacts() string {
	var sess uint32
	_ = windows.ProcessIdToSessionId(uint32(os.Getpid()), &sess)
	ppid := os.Getppid()
	return fmt.Sprintf("session=%d integrity=%s elevated=%v inJob=%s ppid=%d parent=%s", sess, integrityLevel(), windows.GetCurrentProcessToken().IsElevated(), inJob(), ppid, processName(uint32(ppid)))
}

func userFacts() string {
	sid := "?"
	if u, err := windows.GetCurrentProcessToken().GetTokenUser(); err == nil {
		sid = u.User.Sid.String()
	}
	return fmt.Sprintf("user=%s\\%s sid=%s", os.Getenv("USERDOMAIN"), os.Getenv("USERNAME"), sid)
}

type procEntry struct {
	pid, ppid uint32
	exe       string
}

func processes() []procEntry {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer windows.CloseHandle(snap)
	var out []procEntry
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		out = append(out, procEntry{e.ProcessID, e.ParentProcessID, windows.UTF16ToString(e.ExeFile[:])})
	}
	return out
}

func processName(pid uint32) string {
	for _, p := range processes() {
		if p.pid == pid {
			return p.exe
		}
	}
	return "?"
}

type nmEntry struct {
	browser, root, key string
	k                  registry.Key
	listKey            string // allowed_origins | allowed_extensions
	want               string
}

func diagPlatform(w func(format string, a ...any)) {
	entries := []nmEntry{
		{"Chrome", "HKCU", `Software\Google\Chrome\NativeMessagingHosts\` + HostName, registry.CURRENT_USER, "allowed_origins", "chrome-extension://" + ChromeID + "/"},
		{"Chrome", "HKLM", `Software\Google\Chrome\NativeMessagingHosts\` + HostName, registry.LOCAL_MACHINE, "allowed_origins", "chrome-extension://" + ChromeID + "/"},
		{"Firefox", "HKCU", `Software\Mozilla\NativeMessagingHosts\` + HostName, registry.CURRENT_USER, "allowed_extensions", GeckoID},
		{"Firefox", "HKLM", `Software\Mozilla\NativeMessagingHosts\` + HostName, registry.LOCAL_MACHINE, "allowed_extensions", GeckoID},
	}
	w("── Native Messaging registration ──")
	exes := map[string]bool{}
	for _, e := range entries {
		k, err := registry.OpenKey(e.k, e.key, registry.QUERY_VALUE)
		if err != nil {
			w("%s %s\\%s: (none)", e.browser, e.root, e.key)
			continue
		}
		mpath, _, err := k.GetStringValue("")
		k.Close()
		if err != nil {
			w("%s %s: key present but no default value: %v", e.browser, e.root, err)
			continue
		}
		w("%s %s\\%s → %s", e.browser, e.root, e.key, mpath)
		raw, err := os.ReadFile(mpath)
		if err != nil {
			w("   manifest unreadable: %v", err)
			continue
		}
		if len(raw) >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF {
			w("   WARNING: manifest starts with a UTF-8 BOM (Chrome rejects it)")
			raw = raw[3:]
		}
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			w("   manifest is not valid JSON: %v", err)
			continue
		}
		exe, _ := m["path"].(string)
		if exe != "" && !filepath.IsAbs(exe) {
			exe = filepath.Join(filepath.Dir(mpath), exe)
		}
		_, statErr := os.Stat(exe)
		w("   name=%v type=%v path=%s (exists=%v)", m["name"], m["type"], exe, statErr == nil)
		list, _ := m[e.listKey].([]any)
		ok := false
		for _, v := range list {
			if v == e.want {
				ok = true
			}
		}
		w("   %s=%v (contains %s: %v)", e.listKey, list, e.want, ok)
		if exe != "" {
			exes[strings.ToLower(exe)] = true
		}
	}
	if len(exes) > 1 {
		w("WARNING: the browsers start DIFFERENT dgsc-host.exe files — each reads the pairing.key beside its exe")
	}
	w("── running dgsc-host processes ──")
	all := processes()
	names := map[uint32]string{}
	for _, p := range all {
		names[p.pid] = p.exe
	}
	n := 0
	for _, p := range all {
		if strings.EqualFold(p.exe, "dgsc-host.exe") && p.pid != uint32(os.Getpid()) {
			n++
			chain := names[p.ppid]
			if gp := parentOf(all, p.ppid); gp != 0 {
				chain += " ← " + names[gp]
			}
			w("pid %d  parent %d (%s)", p.pid, p.ppid, chain)
		}
	}
	if n == 0 {
		w("(none — open Chrome and Firefox with the extensions enabled, then run diag again)")
	}
}

func parentOf(all []procEntry, pid uint32) uint32 {
	for _, p := range all {
		if p.pid == pid {
			return p.ppid
		}
	}
	return 0
}
