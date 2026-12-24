r"""Process-level smoke test of the real dgsc-host binary (linux build in CI): two instances started the way
Chrome and Firefox start them, linked over the local socket with the pairing key; one-way rule; peer down.
Usage: [DGSC_KEY_FILE=<key>] python3 smoke.py <path-to-dgsc-host> <socket path | Windows pipe name | - for the default>
Without DGSC_KEY_FILE both instances read pairing.key beside the exe (the installed layout).
Runs unchanged on Windows (CI-Windows): there the endpoint is the real named pipe \\.\pipe\<name>."""
import subprocess, struct, json, os, sys, time, threading
def _timeout():
    print("SMOKE FAILED: no link / no answer within 20 s"); sys.stdout.flush(); os._exit(3)
watchdog = threading.Timer(20, _timeout); watchdog.daemon = True; watchdog.start()
EXE, SOCK = sys.argv[1], sys.argv[2]
# SOCK "-" = no override: the shipped default per-user name (Windows: \\.\pipe\dgsc-copier-<SID>)
env=dict(os.environ) if SOCK=="-" else dict(os.environ, DGSC_PIPE=SOCK)
if SOCK=="-": env.pop("DGSC_PIPE", None)
def start(args):
    return subprocess.Popen([EXE]+args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
def send(p,m):
    b=json.dumps(m).encode(); p.stdin.write(struct.pack("<I",len(b))+b); p.stdin.flush()
def recv_any(p):
    n=struct.unpack("<I",p.stdout.read(4))[0]; return json.loads(p.stdout.read(n))
def recv(p):
    # {"type":"link"} pushes (0.4.1 diagnostics) are informational; skip them here
    while True:
        m=recv_any(p)
        if m.get("type")!="link": return m
M=start(["chrome-extension://biimiiinclpppkfchbngoddhflnbndib/","--parent-window=0"])
S=start(["/x/ir.dgsc.copier_host.firefox.json","darya-gold-copier@local"])
a, b = recv(M), recv(S)
assert a["type"] == "peer" and a["status"] == "up" and b["status"] == "up", (a, b)
send(M,{"type":"hello","ref":1}); h=recv(M); assert h["role"]=="MASTER" and h["peer"]=="up" and len(h["pairing"])==9, h
send(S,{"type":"status","ref":11}); st=recv(S); assert st["type"]=="status" and st["peer"]=="up" and st["link"]["state"]=="UP" and st["pairing"]==h["pairing"] and st["link"]["peerPairing"]==h["pairing"], st
print("pipe:", st["link"]["pipe"], "| pairing", st["pairing"], "| slave side mode", st["link"]["mode"])
t0=time.time(); send(M,{"type":"send","ref":2,"body":{"kind":"cmd","action":"OPEN_MARKET","fa":"خرید"}})
assert recv(M)["type"]=="sent"; d=recv(S); assert d["type"]=="deliver" and d["body"]["fa"]=="خرید", d
print("one-way relay through two host processes: %.2f ms" % ((time.time()-t0)*1000))
send(S,{"type":"send","ref":3,"body":{"kind":"cmd"}}); r=recv(S); assert r["error"]=="DIRECTION", r
send(S,{"type":"send","ref":4,"body":{"kind":"ack","status":"CONFIRMED"}}); assert recv(S)["type"]=="sent"; assert recv(M)["body"]["status"]=="CONFIRMED"
M.stdin.close(); M.wait(3); r=recv(S); assert r=={"type":"peer","status":"down"}, r
S.stdin.close(); S.wait(3)
assert M.returncode==0 and S.returncode==0
watchdog.cancel()
print("SMOKE OK")
