#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
"""MCP E2E tests for luci-app-mosdns.

[Intent / 意图] Verify that the packaged MCP declaration, hints and ACL suggestions
are accepted by the MCP server, that tools/list exposes all mosdns.* tools, that
ACL default-deny and read-only grants behave, and that the confirm gate stages,
approves and consumes a write call. The test host uses a stub ubus, so backend
behavior and live deployment are verified separately (see README).
"""
import json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def find_host():
    env = os.environ.get("MCPD_HOST")
    if env:
        return env
    for name in ("mcpd-host", "mcpd"):
        found = shutil.which(name)
        if found:
            return found
    return "mcpd"

HOST = find_host()
PLUGIN = ROOT / "root/usr/share/mosdns/mcp/plugins/mosdns.json"
HINTS = ROOT / "root/usr/share/mosdns/mcp/hints"
READ_ACL = ROOT / "root/usr/share/mosdns/mcp/acl/90-mosdns-read.acl"
WRITE_ACL = ROOT / "root/usr/share/mosdns/mcp/acl/90-mosdns-write.acl"

checks = 0
fails = 0

def check(cond, label, detail=""):
    global checks, fails
    checks += 1
    print(("  ok   " if cond else "  FAIL ") + label + ("" if cond else ("  -- " + str(detail))))
    if not cond:
        fails += 1

class Server:
    def __init__(self, env):
        self.err = tempfile.NamedTemporaryFile(prefix="mosdns-mcpd-", suffix=".log", delete=False)
        e = dict(os.environ); e.update(env)
        self.p = subprocess.Popen([HOST], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=self.err, bufsize=0, env=e)
        self.nid = 1
    def send(self, method, params=None, notify=False):
        m = {"jsonrpc": "2.0", "method": method}
        if not notify:
            m["id"] = self.nid; self.nid += 1
        if params is not None: m["params"] = params
        self.p.stdin.write((json.dumps(m) + "\n").encode()); self.p.stdin.flush()
    def recv(self, timeout=8):
        import select
        end = time.time() + timeout
        while time.time() < end:
            r, _, _ = select.select([self.p.stdout], [], [], max(0, end - time.time()))
            if not r: break
            line = self.p.stdout.readline()
            if not line: break
            return json.loads(line.decode())
        raise TimeoutError("mcpd-host did not answer")
    def call(self, name, args):
        self.send("tools/call", {"name": name, "arguments": args})
        return self.recv()
    def close(self):
        try: self.p.stdin.close()
        except Exception: pass
        try: self.p.wait(timeout=4)
        except Exception: self.p.kill()
        self.err.close()

def payload(resp):
    res = resp.get("result") or {}
    c = (res.get("content") or [{}])[0].get("text", "")
    try:
        return json.loads(c)
    except Exception:
        return {"_text": c, "_isError": res.get("isError")}

def env_for(tmp, with_write):
    auto = tmp / "acl/auto"; auto.mkdir(parents=True, exist_ok=True)
    lib = auto / "mosdns-read"; lib.mkdir()
    shutil.copy(READ_ACL, lib / READ_ACL.name)
    if with_write:
        libw = auto / "mosdns-write"; libw.mkdir()
        shutil.copy(WRITE_ACL, libw / WRITE_ACL.name)
    for d in ("acl/core", "hints/auto", "pending"):
        (tmp / d).mkdir(parents=True, exist_ok=True)
    return {
        "MCPD_PLUGINS_DIR": str(PLUGIN.parent),
        "MCPD_HINTS_CORE": str(HINTS),
        "MCPD_HINTS_AUTO": str(tmp / "hints/auto"),
        "MCPD_ACL_CORE": str(tmp / "acl/core"),
        "MCPD_ACL_AUTO": str(auto),
        "MCPD_ACL_PENDING": str(tmp / "pending"),
        "MCPD_LOG_LEVEL": "3",
    }

def init(srv):
    srv.send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                            "clientInfo": {"name": "mosdns-e2e", "version": "1.0.0"}})
    r = srv.recv()
    check(bool(r.get("result")), "initialize handshake")
    srv.send("notifications/initialized", notify=True)

def main():
    if not Path(HOST).exists():
        print("SKIP: mcpd host build not found at", HOST, "- set MCPD_HOST or add mcpd-host/mcpd to PATH"); return 2
    decl = json.loads(PLUGIN.read_text())
    names = [t["name"] for t in decl["tools"]]
    with tempfile.TemporaryDirectory(prefix="mosdns-mcp-") as td:
        tmp = Path(td)
        # ---- phase 1: read-only ACL ----
        print("== phase 1: read-only ACL, default deny ==")
        srv = Server(env_for(tmp / "read", False))
        try:
            init(srv)
            srv.send("tools/list", {}); r = srv.recv()
            listed = {t["name"]: t for t in (r.get("result") or {}).get("tools", [])}
            check(all(("mosdns." + n) in listed for n in names),
                  "tools/list exposes all %d mosdns.* tools" % len(names),
                  [n for n in names if ("mosdns." + n) not in listed][:5])
            check("ubus_call" in listed, "generic ubus_call tool remains listed")
            check("uci_show" in listed, "generic uci_show tool remains listed")
            for n in names[:5]:
                s = listed.get("mosdns." + n, {}).get("inputSchema", {})
                check(s.get("type") == "object" and isinstance(s.get("properties"), dict)
                      and isinstance(s.get("required"), list) and s.get("additionalProperties") is False,
                      "schema shape of mosdns.%s" % n)
            # allowed read call through ACL
            r = srv.call("mosdns.status", {})
            p = payload(r)
            check((r.get("result") or {}).get("isError") is False and p.get("object") == "mosdns"
                  and p.get("method") == "status", "read-only tool allowed: mosdns.status", r)
            # write tool must be denied without a write rule
            r = srv.call("mosdns.config_apply", {})
            check((r.get("result") or {}).get("isError") is True,
                  "write tool denied under read-only ACL", r)
            # missing required argument rejected by mcpd schema validation
            r = srv.call("mosdns.dns_query", {})
            check(("error" in r) and "name" in json.dumps(r.get("error")),
                  "missing required argument rejected by schema validation", r)
            # required argument with wrong type is rejected by MCP schema validation
            # (the MCP layer only checks required property types; optional types and
            #  additionalProperties are validated again by the rpcd backend)
            r = srv.call("mosdns.dns_query", {"name": 123})
            check("error" in r, "wrong type of required argument rejected by schema validation", r)
        finally:
            srv.close()

        # ---- phase 2: read+write ACL, confirm flow ----
        print("== phase 2: write ACL with confirm gate ==")
        env = env_for(tmp / "write", True)
        srv = Server(env)
        try:
            init(srv)
            srv.send("tools/list", {}); r = srv.recv()
            listed = {t["name"] for t in (r.get("result") or {}).get("tools", [])}
            check(all(("mosdns." + n) in listed for n in names), "all tools listed with write ACL")
            # first call -> staged, operation not executed
            r = srv.call("mosdns.config_apply", {})
            res = r.get("result") or {}
            text = ((res.get("content") or [{}])[0]).get("text", "")
            check(res.get("isError") is True and "staged" in text and "NOT been executed" in text,
                  "confirm gate stages write call and reports it was not executed", text[:200])
            m = re.search(r"Approval request '([0-9a-f]+)' is staged", text)
            check(m is not None, "approval id returned in error text")
            aid = m.group(1) if m else None
            pend = Path(env["MCPD_ACL_PENDING"])
            files = list(pend.glob("approval-*.json"))
            check(len(files) == 1, "one pending approval file created")
            rec = json.loads(files[0].read_text()) if files else {}
            check(rec.get("kind") == "approval" and rec.get("status") == "pending"
                  and rec.get("tool") == "mosdns.config_apply"
                  and rec.get("object") == "plugin.mosdns"
                  and rec.get("method") == "config_apply"
                  and rec.get("arguments") == {},
                  "approval record binds tool + plugin.mosdns + method + arguments", rec)
            # still pending -> retry with id rejected
            r = srv.call("mosdns.config_apply", {"approval": aid})
            check((r.get("result") or {}).get("isError") is True,
                  "unapproved id is rejected", r)
            # simulate a human approval (mcpd --approve would do this)
            rec["status"] = "approved"; rec["expires_at"] = int(time.time()) + 300
            files[0].write_text(json.dumps(rec))
            r = srv.call("mosdns.config_apply", {"approval": aid})
            res = r.get("result") or {}; p = payload(r)
            check(res.get("isError") is False and p.get("object") == "mosdns"
                  and p.get("method") == "config_apply" and p.get("up") is True,
                  "approved call dispatches to ubus mosdns.config_apply", r)
            check(not files[0].exists(), "approval record consumed (one-shot)")
            r = srv.call("mosdns.config_apply", {"approval": aid})
            check((r.get("result") or {}).get("isError") is True,
                  "replaying consumed approval is rejected", r)
            # a different write tool with different args needs its own approval
            r = srv.call("mosdns.service_action", {"action": "restart"})
            res = r.get("result") or {}
            text = ((res.get("content") or [{}])[0]).get("text", "")
            check(res.get("isError") is True and "staged" in text,
                  "second confirm-gated tool is also staged", text[:160])
            # read tools still work freely
            r = srv.call("mosdns.geo_status", {})
            check((r.get("result") or {}).get("isError") is False,
                  "read tool geo_status works alongside write ACL", r)
        finally:
            srv.close()
    print("\n%d checks, %d failures" % (checks, fails))
    return 0 if fails == 0 else 1

if __name__ == "__main__":
    sys.exit(main())
