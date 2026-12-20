#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# Generate the optional MCP plugin declaration, hints and ACL suggestions from one table.
# 由单一表生成本插件的 MCP 工具声明、hints 与 ACL 建议文件，保证工具/后端/ACL 一致。
import json, os, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent

STR = {"type": "string"}
BOOL = {"type": "boolean"}
def INT(mn=None, mx=None, desc=None, default=None):
    d = {"type": "integer"}
    if mn is not None: d["minimum"] = mn
    if mx is not None: d["maximum"] = mx
    if desc: d["description"] = desc
    if default is not None: d["default"] = default
    return d
def STRD(desc, enum=None):
    d = {"type": "string", "description": desc}
    if enum: d["enum"] = enum
    return d
def ARR(item, desc=None):
    d = {"type": "array", "items": item}
    if desc: d["description"] = desc
    return d
def OBJ(props, required=None, desc=None, add=False):
    d = {"type": "object", "properties": props, "required": required or [], "additionalProperties": add}
    if desc: d["description"] = desc
    return d

APPROVAL = STRD("Approval id returned by the confirm gate; after the user approves, retry the same call with this value. / 确认流程返回的审批号，用户批准后带此字段重试。")

UPSTREAM_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description (max 256 chars)"),
    "concurrent": INT(0, 3, "Number of concurrent upstream queries in this group (0-3; 0 = mosdns default 3)"),
    "socks5": STRD("SOCKS5 proxy address, empty for none"),
    "so_mark": INT(0, 2147483647, "Linux socket mark (SO_MARK), 0 = unset"),
    "bind_to_device": STRD("Outbound interface name, empty = unset"),
    "bootstrap": STRD("Bootstrap DNS server host:port, empty = none"),
    "bootstrap_version": STRD("Bootstrap IP version", ["0", "4", "6"]),
}, desc="Upstream group options (patch semantics: only supplied keys change; an empty value clears the option).")
SERVER_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"), "group": STRD("Parent upstream group tag"),
    "tag": STRD("Optional mosdns plugin tag for this upstream (defaults to section name)"),
    "addr": STRD("Upstream address, e.g. udp://223.5.5.5, tcp://1.1.1.1:53, tls://dns.example:853, https://dns.example/dns-query, quic://dns.example:853, tcp+pipeline://..., tls+pipeline://..., h3://..."),
    "dial_addr": STRD("Optional dial address override host:port"),
    "idle_timeout": INT(0, 3600, "Idle connection timeout in seconds (0 = unset)"),
    "enable_pipeline": BOOL, "enable_http3": BOOL, "insecure_skip_verify": BOOL,
    "socks5": STRD("Per-upstream SOCKS5 proxy"), "so_mark": INT(0, 2147483647),
    "bind_to_device": STRD("Outbound interface name"), "bootstrap": STRD("Bootstrap DNS host:port"),
    "bootstrap_version": STRD("Bootstrap IP version", ["0", "4", "6"]),
}, desc="Upstream server options.")
RULE_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"),
    "kind": STRD("Rule set kind", ["domain", "ip"]),
    "exps": ARR(STR, "Inline expressions: domain rules (full:/domain:/keyword:/regexp: or bare suffix) or IP/CIDR entries"),
    "files": ARR(STR, "Extra data files under /etc/mosdns/ (absolute paths)"),
}, desc="Rule set options (patch semantics).")
SEQ_OPTS = OBJ({"enabled": BOOL, "description": STRD("Free-form description"),
                 "auto": BOOL, "description_auto": STRD("ignored")}, desc="Sequence options.")  # replaced below
SEQ_OPTS = OBJ({"enabled": BOOL, "description": STRD("Free-form description"),
                 "auto": BOOL}, desc="Sequence options (auto=true injects query_summary/metrics_collector/hosts/cache/ecs/ttl and reject-without-answer handling around user steps).")
STEP_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"), "sequence": STRD("Owning sequence tag"),
    "order": INT(0, 100000, "Execution order inside the sequence (ascending)"),
    "matches": ARR(STR, "mosdns match expressions, e.g. 'qname cn_domain', 'qtype 1 28', 'has_resp', '!qname keyword:ads'; empty = match all"),
    "exec": STRD("mosdns exec expression, e.g. 'accept', '$forward_tag', 'ttl 60-3600', 'goto tag'"),
}, desc="Pipeline step options (patch semantics).")
LISTENER_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"),
    "protocol": STRD("Listener protocol", ["udp", "tcp", "dot", "doh", "doq"]),
    "listen": STRD("Listen IP address (e.g. 0.0.0.0 or ::)"),
    "port": INT(1, 65535), "entry": STRD("Entry sequence tag"),
    "cert": STRD("TLS certificate path (required for dot/doh/doq)"),
    "key": STRD("TLS private key path (required for dot/doh/doq)"),
    "path": STRD("DoH HTTP path (e.g. /dns-query)"),
    "src_ip_header": STRD("HTTP header carrying the client source IP (DoH)"),
    "idle_timeout": INT(0, 3600, "TLS/HTTP idle timeout in seconds"),
}, desc="Listener options (patch semantics).")
FALLBACK_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"),
    "primary": STRD("Primary plugin tag (sequence/forward/...)"), "secondary": STRD("Secondary plugin tag"),
    "threshold": INT(1, 5000, "Fallback threshold in milliseconds (default 500)"),
    "always_standby": BOOL,
}, required=["primary", "secondary"], desc="Fallback plugin options.")
HOSTS_OPTS = OBJ({
    "enabled": BOOL, "description": STRD("Free-form description"),
    "entries": ARR(STR, "Inline hosts entries, e.g. 'example.com 192.0.2.1' (RFC 5737 example address)"),
    "files": ARR(STR, "Extra hosts files under /etc/mosdns/"),
}, desc="Hosts options (patch semantics).")
CONFIG_UPDATE_OPTS = OBJ({
    "log_level": STRD("Log level", ["debug", "info", "warn", "error"]), "log_file": STRD("Log file path (must be under /tmp/, /var/log/ or /etc/mosdns/, or empty for stdout)"),
    "log_production": BOOL, "api_listen": STRD("API/metrics HTTP listen address (host:port), empty disables"),
    "query_log": BOOL, "enabled": BOOL, "description": STRD("Free-form description"),
    "size": INT(0, 1048576, "Cache capacity in entries"), "lazy_cache_ttl": INT(0, 604800, "Serve stale entries for this many seconds"),
    "dump_file": STRD("Cache dump file path under /tmp/, /var/run/ or /etc/mosdns/"), "dump_interval": INT(1, 86400),
    "ttl_mode": STRD("TTL tuning mode", ["off", "fix", "range"]), "ttl_fix": INT(0, 604800),
    "ttl_min": INT(0, 604800), "ttl_max": INT(0, 604800),
    "forward": BOOL, "send": BOOL, "preset": STRD("Preset ECS IP address"),
    "mask4": INT(0, 32), "mask6": INT(0, 128),
    "entries": ARR(STR, "Hosts entries"), "files": ARR(STR, "Data files under /etc/mosdns/"),
    "geosite_url": STRD("geosite.dat download URL"), "geoip_url": STRD("geoip.dat download URL"),
    "version_url": STRD("Core version check URL (GitHub releases/latest or a mirror that redirects to /tag/vX.Y.Z)"),
    "update_urls": ARR(STR, "Core download URL templates (placeholders ${arch}, ${Arch}, ${version}, ${latest_ver})"),
    "auto_update": BOOL, "auto_time": STRD("HH:MM"), "auto_days": STRD("Schedule", ["daily", "weekly"]),
    "kind": STRD("Rule set kind", ["domain", "ip"]),
    "exps": ARR(STR, "Rule set expressions"), "description_auto": STRD("unused"),
    "concurrent": INT(0, 3), "socks5": STRD("SOCKS5 proxy"), "so_mark": INT(0, 2147483647),
    "bind_to_device": STRD("Outbound interface"), "bootstrap": STRD("Bootstrap DNS host:port"),
    "bootstrap_version": STRD("Bootstrap IP version", ["0", "4", "6"]),
    "group": STRD("Parent upstream group tag"), "tag": STRD("Plugin tag"),
    "addr": STRD("Upstream address"), "dial_addr": STRD("Dial address host:port"),
    "idle_timeout": INT(0, 3600), "enable_pipeline": BOOL, "enable_http3": BOOL,
    "insecure_skip_verify": BOOL, "primary": STRD("Primary plugin tag"), "secondary": STRD("Secondary plugin tag"),
    "threshold": INT(1, 5000), "always_standby": BOOL, "sequence": STRD("Owning sequence tag"),
    "order": INT(0, 100000), "matches": ARR(STR, "Match expressions"), "exec": STRD("Exec expression"),
    "protocol": STRD("Listener protocol", ["udp", "tcp", "dot", "doh", "doq"]),
    "listen": STRD("Listen IP"), "port": INT(1, 65535), "entry": STRD("Entry sequence tag"),
    "cert": STRD("TLS certificate path"), "key": STRD("TLS key path"), "path": STRD("DoH path"),
    "src_ip_header": STRD("DoH source IP header"),
}, desc="Option patch for the selected section; keys are validated against the section type by the backend.")

TOOLS = []
def T(name, desc, readonly, props=None, required=None, effects=None):
    TOOLS.append({"name": name, "description": desc, "readonly": readonly,
                  "schema": OBJ(props or {}, required, add=False),
                  "effects": effects or ("read" if readonly else "write"),
                  "ubus": {"object": "mosdns", "method": name}})

# ---------- read-only tools ----------
T("status", "Read mosdns service status, PID/uptime, version, config summary, metrics (QPS/cache hit rate/latency), upstream health and dnsmasq conflict. / 读取服务状态、版本、配置摘要、指标与上游健康。", True)
T("version", "Read mosdns binary version and plugin version (read-only). / 读取 mosdns 版本与插件版本。", True)
T("config_get", "Read UCI /etc/config/mosdns as an object keyed by section name, plus validation summary and YAML deployment state (secrets masked). / 读取 UCI 配置与摘要（密钥脱敏）。", True)
T("config_yaml", "Render and return the generated mosdns YAML without writing it to disk. / 预览将生成的 mosdns YAML。", True)
T("config_validate", "Validate the current UCI config, or a supplied config snapshot, against mosdns rules; returns errors, warnings, summary and effective sequence. / 校验 UCI 配置。", True,
  {"config": OBJ({}, desc="Optional UCI config snapshot object (keyed by section name with '.type'); omit to validate current UCI", add=True)})
T("backups_list", "List YAML and UCI backup files (newest first). / 列出配置备份。", True)
T("upstream_list", "List upstream groups with flattened options and nested servers (socks5 masked). / 列出上游组与服务器。", True)
T("upstream_test", "Test reachability and latency of configured upstreams by sending a real DNS query through mosdns-helper (UDP/TCP) or TCP connect probe (TLS/HTTPS); quic/h3 are skipped. Read-only but uses the network. / 测试上游连通性与延迟（只读，但会访问网络）。", True,
  {"group": STRD("Only test servers in this upstream group; empty = all enabled groups"),
   "domain": STRD("DNS name to query (default example.com)"),
   "timeout": INT(100, 10000, "Per-upstream timeout in milliseconds (default 3000)")})
T("dns_query", "Send a DNS query to a local resolver through mosdns-helper and return rcode, flags, elapsed time and answers. Read-only but uses the network. / 单域名 DNS 查询测试（只读，但会访问网络）。", True,
  {"name": STRD("DNS name to resolve (required)"), "server": STRD("Resolver IP/host (default 127.0.0.1)"),
   "port": INT(1, 65535, "Resolver port (default: first enabled UDP listener port, else 5335)"),
   "protocol": STRD("Transport, default udp", ["udp", "tcp"]),
   "type": STRD("Record type, default A", ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "PTR", "SRV", "SOA", "ANY"]),
   "timeout": INT(100, 10000, "Timeout in milliseconds (default 3000)")},
  required=["name"])
T("rule_list", "List all rule sets (domain/ip) with enabled state, expressions and data files. / 列出域名/IP 规则集。", True)
T("rule_preset_list", "List built-in rule presets (e.g. cn_foreign split) and their required geo extracts. / 列出内置规则模板。", True)
T("sequence_list", "List routing sequences with their steps. / 列出 sequence 与步骤。", True)
T("sequence_effective", "Preview the effective sequence pipeline after auto injection (hosts/cache/ecs/ttl) and generated YAML summary; validates the config. / 预览最终生效流水线。", True,
  {"sequence": STRD("Optional sequence tag to focus on (empty = whole config validation)")})
T("step_list", "List order, matches and exec of pipeline steps, optionally filtered by sequence. / 列出步骤。", True,
  {"sequence": STRD("Optional sequence tag")})
T("listener_list", "List DNS listeners (udp/tcp/dot/doh/doq) and effective entry/port settings. / 列出监听器。", True)
T("fallback_list", "List fallback plugin definitions. / 列出 fallback 定义。", True)
T("geo_status", "Inspect installed geosite/geoip dat files, version/size/validity, category lists and extracted rule files, plus auto-update schedule state. / 查看 geo 数据与类别。", True)
T("cache_stats", "Read runtime cache statistics (queries, hits, hit rate, size), QPS and upstream latency from the mosdns metrics API. / 读取缓存与运行指标。", True)
T("log_read", "Read a bounded tail of mosdns service logs or query summary lines with optional substring and level filters; secrets are redacted. / 读取并过滤日志。", True,
  {"type": STRD("Log stream, default service", ["service", "query"]),
   "lines": INT(1, 2000, "Number of newest matching lines to return (default 200)"),
   "filter": STRD("Case-sensitive substring filter"), "level": STRD("Log level filter", ["debug", "info", "warn", "error"])})
T("log_export", "Export filtered logs as text (tail limited to 1 MiB, secrets redacted). / 导出日志文本（1MiB 截断）。", True,
  {"type": STRD("Log stream, default service", ["service", "query"]),
   "filter": STRD("Case-sensitive substring filter"), "level": STRD("Log level filter", ["debug", "info", "warn", "error"])})
T("service_status", "Read procd service state (running, PID, uptime, memory, enabled), config validity/effective deployment and dnsmasq port-conflict details. / 读取服务与配置状态。", True)
T("mcp_status", "Read whether MCP integration is enabled, whether the MCP framework directories are present, and whether the plugin/hints declarations are deployed and current. / 查看 MCP 集成开关、框架目录与声明文件部署状态。", True)
T("core_status", "Read the background mosdns core update state (idle/starting/downloading/verifying/installing/restarting/done/failed), progress, backup path and error, plus curl/unzip availability and detected CPU architecture. / 读取核心升级任务状态、进度、备份与失败信息。", True)
T("core_check", "Check the installed mosdns core version and the latest online release version (follows the configured version check URL; read-only but uses the network). Returns local/online versions and whether an update is available; fails silently in the UI on network errors. / 检测本地与在线 mosdns 核心版本（只读但访问网络）。", True)

# ---------- write tools (all confirm-gated in the suggested ACL) ----------
def W(name, desc, props=None, required=None, effects="write", add_approval=True, impact=""):
    p = dict(props or {})
    if add_approval: p["approval"] = APPROVAL
    full = desc + (" Impact: " + impact if impact else "") + " Requires user confirmation (ACL confirm). / 写操作，需用户确认。"
    T(name, full, False, p, required, effects)

W("config_update", "Patch options of one existing UCI section (main/cache/ecs/hosts/geo/set/upstream/upstream_server/sequence/step/listener/mcp/core); with apply=true (default) the config is validated, backed up, rendered to YAML and mosdns is restarted (brief DNS interruption). / 修改一个 UCI 区段；默认立即校验并重启。",
  {"section": STRD("UCI section name to modify (required)"), "options": CONFIG_UPDATE_OPTS,
   "apply": BOOL, "approval": APPROVAL}, required=["section", "options"], impact="writes UCI and, when apply=true, restarts mosdns", add_approval=False)
W("config_apply", "Validate current UCI config, back up the deployed YAML, render /etc/mosdns/config.yaml and restart mosdns (or stop/start with restart=false); automatically rolls back the YAML if the service fails to come up. / 应用当前 UCI 配置并重启服务（失败自动回滚 YAML）。",
  {"restart": BOOL, "approval": APPROVAL}, impact="rewrites /etc/mosdns/config.yaml and restarts the DNS service", add_approval=False)
W("config_rollback", "Restore a YAML backup (newest if backup is omitted) and its matching UCI snapshot when available, then validate and restart mosdns. / 回滚到某个配置备份。",
  {"backup": STRD("Backup filename from backups_list (default: newest)"), "approval": APPROVAL},
  impact="overwrites current YAML/UCI with a backup and restarts mosdns", add_approval=False)
W("config_replace", "Replace the entire UCI mosdns configuration with a supplied snapshot after validation; with apply=true writes YAML and restarts mosdns. Dangerous: all current sections are replaced. / 全量替换配置。",
  {"config": OBJ({}, desc="Complete UCI snapshot object keyed by section name", add=True), "apply": BOOL, "approval": APPROVAL},
  required=["config"], impact="replaces all UCI sections and optionally restarts mosdns", add_approval=False)
W("upstream_add", "Create an upstream forwarding group and optionally its servers (array of {name?, options}); with apply=true the config is applied and mosdns restarted. / 新建上游组及其服务器。",
  {"name": STRD("New section tag"), "options": UPSTREAM_OPTS, "servers": ARR(OBJ({}, desc="Server object {name?, options:{group, tag, addr, ...}}", add=True)),
   "apply": BOOL, "approval": APPROVAL}, required=["name"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("upstream_update", "Patch options of an upstream group (description/concurrent/socks5/so_mark/bind_to_device/bootstrap/...); apply=true restarts mosdns. / 修改上游组。",
  {"name": STRD("Upstream group tag"), "options": UPSTREAM_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("upstream_delete", "Delete an upstream group and all servers belonging to it; apply=true restarts mosdns. / 删除上游组及其服务器。",
  {"name": STRD("Upstream group tag"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="removes the group and dependent servers, then optionally restarts mosdns", add_approval=False)
W("upstream_server_add", "Add an upstream server to an existing group (options.group and options.addr required; name optional); apply=true restarts mosdns. / 向上游组添加服务器。",
  {"name": STRD("Optional new section tag"), "options": SERVER_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("upstream_server_update", "Patch options of an upstream server (group/tag/addr/dial_addr/idle_timeout/pipeline/http3/TLS verification/bootstrap/...); apply=true restarts mosdns. / 修改上游服务器。",
  {"name": STRD("Upstream server section name"), "options": SERVER_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("upstream_server_delete", "Delete an upstream server; apply=true restarts mosdns. / 删除上游服务器。",
  {"name": STRD("Upstream server section name"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("rule_add", "Create a domain/ip rule set with inline expressions and optional data files; apply=true restarts mosdns. / 新建规则集。",
  {"name": STRD("New rule set tag"), "kind": STRD("Rule set kind", ["domain", "ip"]),
   "exps": ARR(STR, "Rule expressions"), "files": ARR(STR, "Extra data files under /etc/mosdns/"),
   "enabled": BOOL, "description": STRD("Description"), "apply": BOOL, "approval": APPROVAL},
  required=["name", "kind"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("rule_update", "Patch a rule set's enabled/description/kind/exps/files; apply=true restarts mosdns. / 修改规则集。",
  {"name": STRD("Rule set tag"), "options": RULE_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("rule_delete", "Delete a rule set (references from pipeline steps will be reported as validation errors); apply=true restarts mosdns. / 删除规则集。",
  {"name": STRD("Rule set tag"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="removes the rule set and optionally restarts mosdns", add_approval=False)
W("rule_add_items", "Append rule items (domain/CIDR expressions) to a rule set; apply=true restarts mosdns. / 向规则集追加条目。",
  {"name": STRD("Rule set tag"), "items": ARR(STR, "New rule expressions"), "apply": BOOL, "approval": APPROVAL},
  required=["name", "items"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("rule_remove_items", "Remove exact rule items from a rule set; apply=true restarts mosdns. / 从规则集移除条目。",
  {"name": STRD("Rule set tag"), "items": ARR(STR, "Expressions to remove"), "apply": BOOL, "approval": APPROVAL},
  required=["name", "items"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("rule_import", "Bulk import rule lines from text (comments/blank lines ignored; max 2 MiB / 20000 lines) into a rule set in append or replace mode; apply=true restarts mosdns. / 批量导入规则文本。",
  {"name": STRD("Rule set tag"), "content": STRD("Text content with one rule per line"),
   "mode": STRD("append (default) or replace", ["append", "replace"]), "kind": STRD("Kind when creating the set", ["domain", "ip"]),
   "description": STRD("Description"), "apply": BOOL, "approval": APPROVAL},
  required=["name", "content"], effects="bulk-write", impact="adds or replaces many rules in one set and optionally restarts mosdns", add_approval=False)
W("rule_preset_apply", "Apply the built-in cn_foreign preset: create/link geosite cn, geoip cn and geosite geolocation-!cn sets and add three steps to a sequence; requires extracted geo files to exist. apply=true restarts mosdns. / 应用国内/国外分流模板。",
  {"preset": STRD("Preset id", ["cn_foreign"]), "sequence": STRD("Sequence tag (default main_seq)"),
   "domestic": STRD("Domestic upstream/sequence plugin tag (default domestic)"), "overseas": STRD("Overseas upstream/sequence plugin tag (default overseas)"),
   "apply": BOOL, "approval": APPROVAL}, required=["preset"],
  impact="adds rule sets and pipeline steps, optionally restarts mosdns", add_approval=False)
W("rule_from_geo", "Extract a geosite/geoip category from the installed dat into a text file and create/update a rule set referencing that file; apply=true restarts mosdns. / 从 geo 分类生成规则集。",
  {"name": STRD("Rule set tag"), "kind": STRD("Geo source kind", ["geosite", "geoip"]),
   "category": STRD("Category name as listed by geo_status"),
   "description": STRD("Description"), "apply": BOOL, "approval": APPROVAL},
  required=["name", "kind", "category"], effects="bulk-write", impact="writes an extracted rule file and updates a rule set, optionally restarts mosdns", add_approval=False)
W("sequence_add", "Create a routing sequence (enabled/description/auto); apply=true restarts mosdns. / 新建 sequence。",
  {"name": STRD("New sequence tag"), "options": SEQ_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("sequence_update", "Patch a sequence's enabled/description/auto options; apply=true restarts mosdns. / 修改 sequence。",
  {"name": STRD("Sequence tag"), "options": SEQ_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("sequence_delete", "Delete a sequence and its steps (listeners referencing it will fail validation); apply=true restarts mosdns. / 删除 sequence 及其步骤。",
  {"name": STRD("Sequence tag"), "apply": BOOL, "approval": APPROVAL},
  required=["name"], impact="removes a sequence and its steps, optionally restarts mosdns", add_approval=False)
W("step_add", "Append a pipeline step (matches list + exec expression) to a sequence with an order value; apply=true restarts mosdns. / 添加流水线步骤。",
  {"sequence": STRD("Owning sequence tag"), "exec": STRD("Exec expression, e.g. '$domestic' or 'accept'"),
   "name": STRD("Optional step tag"), "order": INT(0, 100000, "Order (default max+10)"),
   "matches": ARR(STR, "Match expressions"), "enabled": BOOL, "description": STRD("Description"),
   "apply": BOOL, "approval": APPROVAL}, required=["sequence", "exec"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("step_update", "Patch a step's enabled/description/sequence/order/matches/exec; apply=true restarts mosdns. / 修改步骤。",
  {"name": STRD("Step section name"), "options": STEP_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("step_delete", "Delete a pipeline step; apply=true restarts mosdns. / 删除步骤。",
  {"name": STRD("Step section name"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("step_move", "Move a step up/down inside its sequence by swapping order with its neighbour; apply=true restarts mosdns. / 调整步骤顺序。",
  {"name": STRD("Step section name"), "direction": STRD("Move direction", ["up", "down"]),
   "apply": BOOL, "approval": APPROVAL}, required=["name", "direction"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("listener_add", "Create a DNS listener (udp/tcp/dot/doh/doq) with listen IP, port and entry sequence; TLS listeners require cert/key. apply=true restarts mosdns. / 新建监听器。",
  {"name": STRD("Optional listener tag"), "protocol": STRD("Protocol", ["udp", "tcp", "dot", "doh", "doq"]),
   "listen": STRD("Listen IP address"), "port": INT(1, 65535), "entry": STRD("Entry sequence tag"),
   "cert": STRD("TLS cert path (dot/doh/doq)"), "key": STRD("TLS key path (dot/doh/doq)"),
   "path": STRD("DoH path"), "src_ip_header": STRD("DoH source IP header"),
   "idle_timeout": INT(0, 3600), "enabled": BOOL, "description": STRD("Description"),
   "apply": BOOL, "approval": APPROVAL}, required=["protocol", "listen", "port", "entry"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("listener_update", "Patch a listener's enabled/description/protocol/listen/port/entry/cert/key/path/src_ip_header/idle_timeout; apply=true restarts mosdns. / 修改监听器。",
  {"name": STRD("Listener section name"), "options": LISTENER_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("listener_delete", "Delete a listener; apply=true restarts mosdns. / 删除监听器。",
  {"name": STRD("Listener section name"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("fallback_add", "Create a fallback plugin pointing at primary and secondary plugins with an optional threshold (ms); apply=true restarts mosdns. / 新建 fallback。",
  {"name": STRD("New fallback tag"), "options": FALLBACK_OPTS, "apply": BOOL, "approval": APPROVAL},
  required=["name", "options"], impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("fallback_update", "Patch a fallback's enabled/description/primary/secondary/threshold/always_standby; apply=true restarts mosdns. / 修改 fallback。",
  {"name": STRD("Fallback tag"), "options": OBJ(FALLBACK_OPTS["properties"], desc="Fallback option patch"),
   "apply": BOOL, "approval": APPROVAL}, required=["name", "options"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("fallback_delete", "Delete a fallback plugin; apply=true restarts mosdns. / 删除 fallback。",
  {"name": STRD("Fallback tag"), "apply": BOOL, "approval": APPROVAL}, required=["name"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("hosts_update", "Update the hosts section (inline entries and extra files); apply=true restarts mosdns. / 修改 hosts。",
  {"options": HOSTS_OPTS, "apply": BOOL, "approval": APPROVAL}, required=["options"],
  impact="modifies UCI and optionally restarts mosdns", add_approval=False)
W("geo_update", "Download geosite.dat and/or geoip.dat from the configured URL(s) or a custom URL, validate them, keep a backup and optionally extract selected categories (kind must be geosite or geoip when categories are given). Uses the network. / 下载并校验 geo 数据，失败回滚。",
  {"kind": STRD("all (default), geosite or geoip", ["all", "geosite", "geoip"]),
   "url": STRD("Override download URL (only with kind geosite or geoip)"),
   "categories": ARR(STR, "Optional categories to extract after update (requires kind geosite/geoip)"),
   "approval": APPROVAL}, impact="replaces installed geo data files and extracts rule text; uses network", add_approval=False)
W("geo_extract", "Extract one geosite/geoip category from the installed dat file into /etc/mosdns/geo/<kind>/<slug>.txt. / 提取一个 geo 分类为文本规则文件。",
  {"kind": STRD("Geo source kind", ["geosite", "geoip"]), "category": STRD("Category name"), "approval": APPROVAL},
  required=["kind", "category"], impact="writes extracted rule text under /etc/mosdns/geo", add_approval=False)
W("geo_rollback", "Restore a backed-up geosite/geoip dat file (newest if backup omitted). / 回滚 geo 数据备份。",
  {"kind": STRD("Geo source kind", ["geosite", "geoip"]), "backup": STRD("Backup filename (default newest)"), "approval": APPROVAL},
  required=["kind"], impact="replaces the installed geo dat file", add_approval=False)
W("geo_schedule_apply", "Enable/disable automatic geo updates and configure time (HH:MM) and daily/weekly schedule; updates UCI and /etc/crontabs/root markers. / 配置自动更新定时任务。",
  {"enabled": BOOL, "auto_time": STRD("HH:MM 24h"), "auto_days": STRD("Schedule", ["daily", "weekly"]), "approval": APPROVAL},
  impact="modifies UCI and root crontab", add_approval=False)
W("cache_flush", "Flush the mosdns DNS cache through its API (clears cached answers immediately). / 清空缓存。",
  {"approval": APPROVAL}, impact="clears all cached DNS entries", add_approval=False)
W("log_clear", "Clear mosdns logs: all deletes the log file; query removes query summary lines while keeping other lines; service deletes the file (same as all). / 清空日志。",
  {"type": STRD("all (default), service or query", ["all", "service", "query"]), "approval": APPROVAL},
  impact="deletes log content (query mode removes query summary lines)", add_approval=False)
W("service_action", "Start, stop, restart or reload the mosdns procd service; stopping breaks DNS resolution for clients using it. / 启停/重启服务。",
  {"action": STRD("Service action", ["start", "stop", "restart", "reload"]), "approval": APPROVAL},
  required=["action"], effects="dangerous", impact="changes DNS service availability", add_approval=False)
W("service_autostart", "Enable or disable mosdns start on boot via the init script. / 开关开机自启。",
  {"enabled": BOOL, "approval": APPROVAL}, required=["enabled"],
  impact="changes boot-time service state", add_approval=False)
W("mcp_set_enabled", "Enable or disable the optional MCP integration. Enabling deploys the mosdns MCP tool declaration and hints into /usr/share/mcp (requires the mcpd/mcp-hints-core packages); disabling removes the deployed declaration/hints and asks mcpd to reload. Does not restart mosdns. / 开关 MCP 集成：启用时部署工具声明与 hints（需已安装 mcpd/mcp-hints-core），停用时移除并请求 mcpd 重载；不重启 mosdns。",
  {"enabled": BOOL, "approval": APPROVAL}, required=["enabled"],
  impact="installs or removes this plugin's MCP tool declaration and hints under /usr/share/mcp", add_approval=False)
W("core_update", "Download the latest official mosdns core binary for this CPU architecture from the configured mirror URLs, verify its version and ELF header, back up the current /usr/bin/mosdns and replace it atomically, then restart mosdns; restores the previous binary and restarts it if the new binary fails to start. The task runs in the background (poll core_status). / 后台下载并升级 mosdns 核心：校验版本与 ELF、备份旧二进制、原子替换并重启服务，失败自动恢复旧版本。",
  {"approval": APPROVAL}, effects="dangerous",
  impact="replaces /usr/bin/mosdns and restarts the DNS service (automatic rollback on startup failure)", add_approval=False)
W("core_config_update", "Update the core version check URL and core download URL list (placeholders ${arch}, ${Arch}, ${version}, ${latest_ver}); does not restart mosdns. / 保存核心版本检测 URL 与核心下载链接模板；不重启 mosdns。",
  {"version_url": STRD("Version check URL (required)"),
   "update_urls": ARR(STR, "Core download URL templates (empty uses defaults)"),
   "approval": APPROVAL}, required=["version_url", "update_urls"],
  impact="modifies UCI core settings (does not restart mosdns)", add_approval=False)

READONLY = [t for t in TOOLS if t["readonly"]]
WRITABLE = [t for t in TOOLS if not t["readonly"]]

def dump(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

# ---- plugin declaration ----
plugin = {"version": "1.0", "name": "mosdns",
          "description": "luci-app-mosdns control plane: DNS service status/config/upstreams/rules/pipeline/listeners/geo data/cache/logs/service control (via native rpcd ubus object mosdns).",
          "tools": [{"name": t["name"], "description": t["description"], "readonly": bool(t["readonly"]),
                     "schema": t["schema"], "ubus": t["ubus"]} for t in TOOLS]}
dump(ROOT / "root/usr/share/mosdns/mcp/plugins/mosdns.json", plugin)

# ---- hints for generic ubus tool ----
methods = {}
for t in TOOLS:
    methods[t["name"]] = {
        "summary": t["description"].split(" Impact: ")[0].split(" Requires user confirmation")[0],
        "readonly": bool(t["readonly"]),
        "annotations": {
            "readOnlyHint": bool(t["readonly"]),
            "destructiveHint": t["effects"] in ("dangerous", "bulk-write"),
            "idempotentHint": bool(t["readonly"]),
            "openWorldHint": t["name"] in ("upstream_test", "dns_query", "geo_update"),
        },
    }
hints = {"version": "1.0", "ubus_object": "mosdns",
         "summary": "mosdns DNS 服务管理（luci-app-mosdns 的 rpcd/ubus 对象）",
         "source": "core",
         "_note": "这些方法经 /usr/share/rpcd/ucode/mosdns 实现，UCI /etc/config/mosdns 为唯一真相；写方法可带 apply 参数触发校验+重启。是否启用 MCP 由 LuCI 配置页或 mosdns.mcp_set_enabled 控制，启用后由 /usr/share/mosdns/mcp/ 部署到 /usr/share/mcp/；权限仍由 ACL 决定，hints 只影响语义，不授予权限。",
         "methods": methods}
dump(ROOT / "root/usr/share/mosdns/mcp/hints/mosdns.json", hints)

# ---- ACL suggestion files ----
def acl_file(name, access, confirm, desc):
    lines = ["# " + desc,
             "# Suggestion only: not active until an administrator explicitly imports it:",
             "#   mcp-acl-import check %s" % ("/usr/share/mosdns/mcp/acl/" + name),
             "#   mcp-acl-import add   %s %s" % ("/usr/share/mosdns/mcp/acl/" + name, name[:-4]),
             "# 本文件只是建议规则，未经 mcp-acl-import 显式安装不会生效。"]
    for t in (READONLY if access == "read" else WRITABLE):
        rule = "%s plugin.mosdns %s" % (access, t["name"])
        if confirm: rule += " confirm"
        comment = t["description"].split(". /")[0].replace("\n", " ")
        if len(comment) > 110: comment = comment[:107] + "..."
        lines.append("%-60s # %s" % (rule, comment))
    p = ROOT / "root/usr/share/mosdns/mcp/acl" / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("\n".join(lines) + "\n", encoding="utf-8")

acl_file("90-mosdns-read.acl", "read", False, "mosdns.* read-only tools (status/config/upstreams/rules/pipeline/geo status/cache stats/log read/service status).")
acl_file("90-mosdns-write.acl", "write", True, "mosdns.* write and dangerous tools; EVERY rule is confirm-gated so an AI cannot apply changes silently.")

print("tools:", len(TOOLS), "readonly:", len(READONLY), "write:", len(WRITABLE))
