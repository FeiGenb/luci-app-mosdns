# luci-app-mosdns

[简体中文](README.md) | **English**

A LuCI management plugin for **mosdns 5.3.3** on OpenWrt / ImmortalWrt. It provides an overview, configuration management, upstreams, rules, pipelines, geo data, cache/logs, service control and official core upgrades. The MCP integration is an **optional feature**, disabled by default. Once enabled on the LuCI configuration page, the plugin deploys its tool declarations and hints to the MCP framework so that the LuCI pages and MCP clients share the same rpcd/ubus backend.

- Development baseline: developed against ImmortalWrt and OpenWrt mainline; other branches/derivatives are untested
- Compatibility: the source and scripts contain no architecture-specific logic and are intended for all OpenWrt-supported targets by default; package management follows the target branch's apk/opkg mechanism
- Runtime dependencies: `luci-base`, `rpcd`, `rpcd-mod-ucode`, `ucode` (with `ucode-mod-fs/uci/ubus`), `mosdns` (5.3.3), `curl`, `unzip`, `ca-bundle` (pulled automatically via the Makefile `LUCI_DEPENDS`; `curl`/`unzip` are used for geo and core-upgrade downloads/extraction)
- Core upgrade: opening the configuration page checks the online mosdns version in the background (failures are silent), shows local/online version differences and lets the user click `Update core version`; by default the latest core is downloaded from the official GitHub Release `mosdns-linux-${arch}.zip`, verified for version and ELF architecture, with the old binary backed up, atomically replaced and mosdns restarted—rolling back automatically if the new binary fails to start (`curl` + `unzip`, custom URL templates supported)
- Optional MCP build sub-option (menuconfig): `Include MCP integration (mcpd + mcp-hints-core)`, **disabled by default**. Selecting it pulls `mcpd` and `mcp-hints-core` into the firmware. This package always ships the staging declarations so MCP can be enabled later after installing the MCP packages separately
- Optional MCP runtime dependencies (provided by the target firmware): `mcpd` is required (it provides `/usr/sbin/mcpd` and `/usr/share/mcp/plugins`); `mcp-hints-core` supplies shared hints/ACL and is recommended. This package does not implement an MCP service itself

## Architecture

```
LuCI browser (JS view / form / rpc, all through native LuCI channels)
   │  ubus / rpcd (LuCI session ACL)
   ▼
rpcd-mod-ucode object "mosdns"  (/usr/share/rpcd/ucode/mosdns)
   ├── UCI /etc/config/mosdns        ← single source of truth
   ├── /usr/share/mosdns/lib.uc      ← validation + mosdns 5.3.3 YAML rendering
   ├── /etc/mosdns/config.yaml       ← atomic write + automatic backup + rollback on failure
   ├── mosdns-helper (C)             ← DNS queries / TCP probing / geo dat parsing
   ├── /etc/init.d/mosdns (procd)    ← start/stop/restart/reload/enable/disable
   ├── /usr/share/mosdns/core-update.uc ← background core-upgrade worker (download/verify/replace/rollback)
   ├── /etc/mosdns/backups/core-before-upgrade.bin ← single temporary pre-upgrade backup (removed after success)
   ├── /etc/mosdns/geo/              ← geosite/geoip dat files and extracted txt rules
   └── mosdns HTTP API (/metrics, /plugins/<tag>/flush) + log files

Optional MCP integration (mcp switch on the LuCI configuration page, disabled by default)
MCP client → mcpd → ubus "mosdns" (shares the same backend methods as LuCI)
When enabled: tool declarations and hints under /usr/share/mosdns/mcp/ are deployed to /usr/share/mcp/
```

LuCI and MCP share the same rpcd/ubus methods and the single UCI source of truth; business logic is not duplicated. Whether MCP is enabled is controlled by `mosdns.mcp`: when enabled the backend deploys the tool declarations and hints to the MCP framework paths, and removes them when disabled. Suggested ACL files are never installed automatically and must be imported explicitly by an administrator. The rpcd ACL controls LuCI user permissions, while the MCP ACL controls MCP tool permissions.

## Directory layout

```
luci-app-mosdns/
├── Makefile                                  luci.mk package definition
├── README.md / README.en.md                  Chinese / English README
├── LICENSE                                   MITNC-1.0 license text
├── src/                                      mosdns-helper.c + src/Makefile (cross compile)
├── root/
│   ├── etc/config/mosdns                     default UCI configuration
│   ├── etc/uci-defaults/90_luci-app-mosdns   render the initial YAML after installation
│   ├── usr/share/rpcd/ucode/mosdns           rpcd/ubus backend (67 methods)
│   ├── usr/share/rpcd/acl.d/luci-app-mosdns.json   LuCI ACL (read/write split)
│   ├── usr/share/luci/menu.d/luci-app-mosdns.json  LuCI menu
│   ├── usr/share/mosdns/{lib.uc,render.uc,core-update.uc}  validator/YAML generator, init renderer and core-upgrade worker
│   ├── usr/share/mosdns/mcp/plugins/mosdns.json   packaged MCP tool declarations (not deployed by default)
│   ├── usr/share/mosdns/mcp/hints/mosdns.json     packaged MCP hints (not deployed by default)
│   └── usr/share/mosdns/mcp/acl/90-mosdns-{read,write}.acl  suggested MCP ACLs (explicit import required)
├── htdocs/luci-static/resources/view/mosdns/  7 LuCI views + common.js + style.css
├── po/{templates,zh_Hans,en}/                 375 msgid translations
├── tools/{gen_mcp.py,gen_po.py,zh_Hans.json}  tool-declaration / translation generators
└── tests/                                     MCP protocol/ACL/confirm tests and config-page MCP visibility / core-upgrade UI tests
```

## Features

1. **Overview**: service state, PID/uptime/memory, mosdns and plugin versions, listening ports, effective configuration summary, total queries/QPS/cache hit rate/latency/upstream health (read from the mosdns `/metrics` endpoint by the rpcd backend), and a dnsmasq port-53 conflict hint (reported only; dnsmasq configuration is never modified).
2. **Configuration management**: log level/output/production mode, API and metrics listen address, UDP/TCP/DoT/DoH/DoQ listeners, cache size/lazy TTL/dump/TTL adjustment (fix/range), ECS, bootstrap, upstream forwarding groups (UDP/TCP/DoT/DoH/DoQ/`tcp+pipeline`/`tls+pipeline`/`h3`, concurrency, SOCKS5, bind_to_device, fallback primary/secondary/threshold), hosts, domain/IP rule sets, sequence pipelines and steps, pre-change validation, automatic backup before saving, apply/reload/restart, backup list and rollback, YAML preview.
3. **Rule management**: domain full/domain/keyword/regexp and CIDR/IP rule set create/update/delete, enable/disable, single-item add/remove, bulk import (≤2 MiB / 20000 lines), inline-expression export on the rules page, priority (step order) move up/down, built-in "domestic/overseas split" preset (`rule_preset_apply`), generate rule sets from geo categories, effective-rule preview (`sequence_effective`).
4. **Upstreams and latency tests**: multiple upstream groups and server CRUD, UDP/TCP real DNS query latency tests (monotonic timing), TLS/HTTPS TCP reachability probes, single-domain query tests (the rpcd backend calls the C helper; the browser never connects directly).
5. **Geo data management**: geosite/geoip dat status, size, category count and category listing; HTTP/HTTPS download/update, custom URLs, validation before replacement, backups (rollback supported), extraction of a category to `/etc/mosdns/geo/<kind>/<slug>.txt`; automatic update schedule (marker block in `/etc/crontabs/root`).
6. **Cache and logs**: hit statistics and cache flush (calls the mosdns API `/plugins/<cache_tag>/flush`); service/query log reading, line/level/keyword filtering, export (≤1 MiB), clearing; sensitive values are redacted.
7. **Service control**: start/stop/restart/reload, autostart, status indicator, configuration self-check, whether the effective YAML is up to date; port-53 dnsmasq conflict hint.
8. **UI/internationalization**: native LuCI JS style, loading/failure retry/empty states, Chinese + English PO files, phone-width adaptation.
9. **Security**: all writes are validated by the backend (strict rpcd argument whitelist plus ucode validation), path whitelists, atomic writes, automatic rollback when a restart fails, commands invoked with argv arrays (no shell concatenation), YAML is never written directly by the browser, credentials such as socks5 are redacted in responses and logs, least-privilege ACLs.
10. **Core upgrade**: opening the configuration page checks the online version in the background (`version_url`, failures are silent); when the check succeeds, the local and online version numbers are shown, and the `Update core version` button appears only when a newer version exists. The backend downloads a zip through the URL templates in `core.update_urls` (defaults are the official GitHub `releases/latest/download/mosdns-linux-${arch}.zip` and `releases/download/${version}/...`; placeholders `${arch}`/`${Arch}`/`${version}`/`${latest_ver}`), extracts `mosdns` with `unzip`, verifies version and ELF architecture, backs up the current `/usr/bin/mosdns` to `/etc/mosdns/backups/core-before-upgrade.bin`, atomically replaces it and restarts the service; if the new core cannot start, the old binary is restored and mosdns restarted. Only one temporary pre-upgrade backup is kept, and the old core is removed after a successful upgrade (and after a successful rollback). The upgrade runs in the background and its state is polled through `core_status`; state file `/var/run/mosdns-core-update.json`; download cap 64 MiB.
11. **Optional MCP integration**: the `mcp` section of `/etc/config/mosdns` (disabled by default) controls whether the plugin deploys its tool declarations and hints to the MCP framework. When enabled, `/usr/share/mosdns/mcp/plugins/mosdns.json` is deployed to `/usr/share/mcp/plugins/mosdns.json` and hints to `/usr/share/mcp/hints/core/mosdns.json`; disabling removes them. Toggling does not restart mosdns. The `Enable MCP integration` switch is shown on the LuCI configuration page only when `mcpd` is actually installed (`/usr/sbin/mcpd` and `/usr/share/mcp/plugins` exist); otherwise it is hidden and the backend refuses to enable it and rolls back. With menuconfig's `Include MCP integration (mcpd + mcp-hints-core)` sub-option (disabled by default), the MCP runtime packages are built into the firmware.

### Explicit mosdns 5.3.3 capability boundaries (no invented fields)

- In 5.3.3 the cache plugin only has `size`, `lazy_cache_ttl`, `dump_file` and `dump_interval`; there is **no separate negative-cache TTL or prefetch option**. Whether negative responses are cached is decided by mosdns internals; `lazy_cache_ttl` provides stale serving after expiry (the closest capability to prefetch/stale fallback). The UI does not fabricate non-existent fields.
- 5.3.3 **cannot read geosite/geoip dat files directly** and has no v2fly/geoip category matcher. This plugin uses `mosdns-helper` to parse V2Ray dat files and extract them into text files referenced by `domain_set` / `ip_set` (`/etc/mosdns/geo/...`), then matches them in sequences with `qname $set` / `resp_ip $set`.
- The 5.3.3 forward plugin has no built-in periodic health check; `fallback` (primary/secondary/threshold/always_standby) provides failover and upstream latency probing is on demand.
- quic/h3 upstreams are configuration/display only and are not probed (the built-in helper has no QUIC stack); UDP/TCP perform real DNS queries and tls/https probe TCP connection time.
- Applying a changed mosdns configuration requires restarting the process (5.3.3 has no configuration hot reload). "Reload" means procd reload (stop/start) and causes a brief DNS interruption.

## UCI configuration fields (`/etc/config/mosdns`)

The type is declared by `config <type> '<section>'`; use `list` for list fields (single-element lists must stay lists). `description` is informational only and is not emitted to YAML. Sections with `enabled=0` do not generate the corresponding mosdns plugin.

| Type | Options (defaults) | Generated mosdns configuration |
| --- | --- | --- |
| `main` (singleton) | `log_level=info`, `log_file=/tmp/mosdns.log`, `log_production=0`, `api_listen=127.0.0.1:9091`, `query_log=1` | `log.*`, `api.http`; when `query_log=1`, a `query_summary` step is injected automatically |
| `cache` (singleton) | `enabled=1`, `size=4096`, `lazy_cache_ttl=0`, `dump_file=`, `dump_interval=600`, `ttl_mode=off`, `ttl_fix=600`, `ttl_min=300`, `ttl_max=3600` | `cache` plugin (tag `__cache`); a `ttl` step is injected when `ttl_mode` is not off |
| `ecs` (singleton) | `enabled=0`, `forward=0`, `send=0`, `preset=`, `mask4=24`, `mask6=48` | `ecs_handler` plugin (tag `__ecs`), injected automatically |
| `hosts` (singleton) | `enabled=1`, `entries` (list), `files` (list, paths under `/etc/mosdns/`) | `hosts` plugin (tag `__hosts`), injected automatically with `has_resp → accept` after a hosts hit |
| `geo` (singleton) | `enabled=1`, `geosite_url` (default v2fly domain-list-community `dlc.dat`), `geoip_url` (default v2fly `geoip.dat`), `auto_update=0`, `auto_time=04:00`, `auto_days=daily` | no YAML; controls geo downloads/scheduled updates |
| `mcp` (singleton) | `enabled=0`, `description=` | no YAML; controls deploying the tool declarations and hints under `/usr/share/mosdns/mcp/` to `/usr/share/mcp/` |
| `core` (singleton) | `version_url=https://github.com/IrineSistiana/mosdns/releases/latest`, `update_urls` (list, 1~8 entries, default GitHub official zip templates; empty means built-in defaults), `description=` | no YAML; controls the online version check and download link templates for core upgrades (`version_url` allows only `${arch}`/`${Arch}` placeholders; `update_urls` allows `${arch}`/`${Arch}`/`${version}`/`${latest_ver}`) |
| `set` | `enabled=1`, `kind=domain|ip`, `exps` (list: `full:`/`domain:`/`keyword:`/`regexp:` or a bare suffix; IP/CIDR), `files` (list) | `domain_set` / `ip_set` plugin; tag is the section name |
| `upstream` | `enabled=1`, `concurrent=0` (0 = mosdns default 3, max 3), `socks5=`, `so_mark=0`, `bind_to_device=`, `bootstrap=`, `bootstrap_version=0` | `forward` plugin (tag is the section name); servers come from `upstream_server` |
| `upstream_server` | `group` (parent upstream name), `tag=` (defaults to the section name), `addr` (e.g. `udp://223.5.5.5`, `tcp://119.29.29.29:53`, `tls://dns.example:853`, `https://1.1.1.1/dns-query`, `quic://...`, `tcp+pipeline://...`, `tls+pipeline://...`, `h3://...`), `dial_addr=`, `idle_timeout=0`, `enable_pipeline=0`, `enable_http3=0`, `insecure_skip_verify=0`, `socks5=`, `so_mark=0`, `bind_to_device=`, `bootstrap=`, `bootstrap_version=0` | an `upstreams[]` entry of that `forward` |
| `fallback` | `enabled=1`, `primary`, `secondary` (plugin tags), `threshold=500` (ms), `always_standby=0` | `fallback` plugin |
| `sequence` | `enabled=1`, `auto=0` (1 = auto-inject `query_summary`, `metrics_collector`, `$__hosts`, `$__ecs`, `$__cache`, `has_resp→accept`, `ttl`) | `sequence` plugin; tag is the section name |
| `step` | `enabled=1`, `sequence` (parent sequence), `order=10` (ascending; smaller runs first), `matches` (list, e.g. `qname $set`, `qtype 1 28`, `has_resp`, `!qname keyword:ads`), `exec` (e.g. `accept`, `reject`, `$forward_tag`, `ttl 60-3600`, `goto tag`) | a `rules[]` entry of the owning `sequence` |
| `listener` | `enabled=1`, `protocol=udp|tcp|dot|doh|doq`, `listen=127.0.0.1`, `port=5335`, `entry=main` (usually a sequence tag), `cert=`, `key=`, `path=/dns-query`, `src_ip_header=`, `idle_timeout=0` | udp→`udp_server`; tcp→`tcp_server`; dot→`tcp_server` with cert/key; doh→`http_server` (cert/key optional; plain HTTP by default); doq→`quic_server` with cert/key |

Validation key points: tags must match `[A-Za-z0-9_.-]`; paths such as `files`/`cert`/`key` must be in whitelisted directories (data files under `/etc/mosdns/`; TLS certificates may be under `/etc/`, `/usr/share/`, `/tmp/`); `$tag` references in sequence steps must exist and be enabled; listener ports must not conflict within the same protocol family; TLS dot/doq require cert+key; `log_file` is restricted to `/tmp/`, `/var/log/` or `/etc/mosdns/`.

The default configuration provides `main_seq` (domestic domains go to the UDP/TCP `domestic` group, everything else to the DoH `overseas` group) and UDP/TCP listeners on port 5335, **avoiding port 53 out of the box so dnsmasq is not affected**. To take over port 53, change the listener port yourself, or handle dnsmasq based on the hint on the LuCI page (this plugin never modifies dnsmasq automatically).

## Files and data paths

| Path | Purpose |
| --- | --- |
| `/etc/config/mosdns` | single source of truth (UCI) |
| `/etc/mosdns/config.yaml` | rendered by the backend; the browser never writes it directly |
| `/etc/mosdns/backups/` | `config-<ts>.yaml`, `uci-<ts>.cfg`, `geo-<kind>-<ts>.dat` (latest 20 of each kept); `core-before-upgrade.bin` (single temporary pre-upgrade backup; removed after success or a successful rollback, kept only when rollback fails) |
| `/etc/mosdns/geo/source/geosite.dat` | geosite source file (default dlc.dat format) |
| `/etc/mosdns/geo/source/geoip.dat` | geoip source file |
| `/etc/mosdns/geo/geosite/<slug>.txt`, `geoip/<slug>.txt` | extracted rule text (referenced by rule-set `files`) |
| `/etc/mosdns/geo/state.json` | update time and extracted-category records |
| `/etc/crontabs/root` | scheduled update task inside the `# BEGIN/END luci-app-mosdns geo-update` marker block |
| `/var/run/mosdns_ui_stats.json` | previous counter sample used for QPS calculation |
| `/var/run/mosdns-core-update.json` | core-upgrade task state (`state`/`progress`/`backup`/`error`), lost on reboot |
| `/var/run/mosdns-core-update.request.json`, `/var/run/mosdns-core-update.lock` | core-upgrade worker request file and concurrency lock (exist only while upgrading) |
| mosdns `log_file` (default `/tmp/mosdns.log`) | service logs and query summary logs |
| `/usr/share/rpcd/ucode/mosdns` | rpcd/ubus backend |
| `/usr/share/mosdns/{lib.uc,render.uc}` | generator / install-time init renderer |
| `/usr/share/mosdns/core-update.uc` | background core-upgrade worker (download/extract/ELF verification/backup/replace/rollback) |
| `/usr/sbin/mosdns-helper` | DNS/geo helper (C, cross compiled) |
| `/usr/share/mosdns/mcp/plugins/mosdns.json` | packaged MCP tool declaration (staging; not deployed by default) |
| `/usr/share/mosdns/mcp/hints/mosdns.json` | packaged MCP hints (staging; not deployed by default) |
| `/usr/share/mosdns/mcp/acl/90-mosdns-{read,write}.acl` | suggested MCP ACL files; only effective after explicit import |
| `/usr/share/mcp/plugins/mosdns.json`, `/usr/share/mcp/hints/core/mosdns.json` | active declarations/hints deployed when MCP is enabled; removed when disabled |

Log reading constraints: when `log_file` is empty (output to stdout), reading/exporting/clearing from a file is unavailable; reads take the last ≤2 MiB and exports ≤1 MiB; filtering supports substring and log level; values of `password`/`token`/`secret`/`api_key` and `socks5` credentials are redacted to `***`.

## Build and installation

### Building inside an OpenWrt / ImmortalWrt tree

Place this directory in the package directory of the build tree (for example `package/feeds/<feed>/luci-app-mosdns`, or link it into a feed). Selecting only `luci-app-mosdns` is enough (its `LUCI_DEPENDS` automatically selects `mosdns` and other dependencies via kconfig); no manual selection of the backend service is needed. A sub-option `Include MCP integration (mcpd + mcp-hints-core)` appears under its menu (disabled by default). Selecting it builds the MCP runtime into the firmware; when not selected, this package still installs the staging MCP declarations so MCP packages can be installed separately later and enabled on the configuration page:

```sh
make package/<feed>/luci-app-mosdns/compile V=s CONFIG_PACKAGE_luci-app-mosdns=y
# If this package is already selected in .config:
make package/<feed>/luci-app-mosdns/compile V=s
```

`luci.mk` invokes `clean compile` in `src/Makefile` during `Build/Compile`, using the build system's cross compiler (`$(TARGET_CC)` / `$(TARGET_CFLAGS)`) to build `mosdns-helper`; `install` copies it to `$(DESTDIR)/usr/sbin/`. The package artifacts are placed in `bin/packages/<arch>/.../`; the package format is determined by the target branch's apk/opkg mechanism.

Building the helper manually (requires gcc + Linux headers):

```sh
make -C src
# Produces src/mosdns-helper; can be used on an x86_64 host with ucode and mosdns 5.3.3 for verification
```

On first installation, `uci-defaults` renders `/etc/mosdns/config.yaml` from UCI, replacing the old example configuration shipped by the mosdns package (mosdns 5.3.3 is no longer compatible with that example). `/etc/config/mosdns` is in conffiles so user configuration is preserved across upgrades; `postinst` clears the LuCI index cache and reloads rpcd, and synchronizes the active MCP declarations with `mosdns.mcp.enabled` after installation/upgrade (removing old active files when disabled). The MCP switch is shown in LuCI only when `mcpd` is actually installed (`/usr/sbin/mcpd` and `/usr/share/mcp/plugins` exist); if either is missing, the switch is hidden and a backend enable request returns a readable error and rolls back the UCI configuration.

### Is the generated configuration valid?

Self-test method: render the default UCI into YAML through `lib.build`, then run the mosdns 5.3.3 binary as `mosdns start -c <yaml> -d <workdir>`. If it is still running after 2–3 seconds (`timeout` returns 124), the configuration loaded successfully. See "Testing" below for this repository's test results.

## rpcd/ubus backend methods (object `mosdns`)

All methods are registered through `rpcd-mod-ucode`; `args` are declared strictly by the rpcd argument whitelist, and undeclared arguments are rejected by rpcd (`ubus_rpc_session` excepted). The "Type" column corresponds to the read/write groups of the LuCI ACL; on the MCP side, all write tools carry `confirm` in the suggested ACL. Argument names come from the MCP schemas (the `args` keys); write tools also accept an optional `approval` (the approval id returned when retrying an MCP confirmation, declared by rpcd and ignored).

| Method | Arguments | Type | MCP confirm | Description |
| --- | --- | --- | --- | --- |
| `status` | — | read | — | Read service state, version, configuration summary, metrics and upstream health. |
| `version` | — | read | — | Read the mosdns version and plugin version. |
| `config_get` | — | read | — | Read the UCI configuration and summary (secrets redacted). |
| `config_yaml` | — | read | — | Preview the mosdns YAML that will be generated. |
| `config_validate` | config | read | — | Validate the UCI configuration. |
| `backups_list` | — | read | — | List configuration backups. |
| `upstream_list` | — | read | — | List upstream groups and servers. |
| `upstream_test` | group, domain, timeout | read | — | Test upstream reachability and latency (read-only, but accesses the network). |
| `dns_query` | name, server, port, protocol, type, timeout | read | — | Single-domain DNS query test (read-only, but accesses the network). |
| `rule_list` | — | read | — | List domain/IP rule sets. |
| `rule_preset_list` | — | read | — | List built-in rule presets. |
| `sequence_list` | — | read | — | List sequences and steps. |
| `sequence_effective` | sequence | read | — | Preview the final effective pipeline. |
| `step_list` | sequence | read | — | List steps. |
| `listener_list` | — | read | — | List listeners. |
| `fallback_list` | — | read | — | List fallback definitions. |
| `geo_status` | — | read | — | Show geo data and categories. |
| `cache_stats` | — | read | — | Read cache and runtime metrics. |
| `log_read` | type, lines, filter, level | read | — | Read and filter logs. |
| `log_export` | type, filter, level | read | — | Export log text (truncated to 1 MiB). |
| `service_status` | — | read | — | Read service and configuration state. |
| `mcp_status` | — | read | — | Query the MCP integration switch, framework directories and deployment status. |
| `core_status` | — | read | — | Read background core-upgrade state (idle/starting/downloading/verifying/installing/restarting/done/failed), progress, backup and error, plus worker/curl/unzip availability and the detected CPU architecture. |
| `core_check` | — | read | — | Check local and online mosdns versions (network access); returns `local`/`online`/`update_available`, or a readable error on failure (silent on the LuCI page). |
| `config_update` | section, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `config_apply` | restart, approval | write | yes | Write operation; requires user confirmation. |
| `config_rollback` | backup, approval | write | yes | Write operation; requires user confirmation. |
| `config_replace` | config, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_add` | name, options, servers, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_server_add` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_server_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `upstream_server_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_add` | name, kind, exps, files, enabled, description, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_add_items` | name, items, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_remove_items` | name, items, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_import` | name, content, mode, kind, description, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_preset_apply` | preset, sequence, domestic, overseas, apply, approval | write | yes | Write operation; requires user confirmation. |
| `rule_from_geo` | name, kind, category, description, apply, approval | write | yes | Write operation; requires user confirmation. |
| `sequence_add` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `sequence_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `sequence_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `step_add` | sequence, exec, name, order, matches, enabled, description, apply, approval | write | yes | Write operation; requires user confirmation. |
| `step_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `step_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `step_move` | name, direction, apply, approval | write | yes | Write operation; requires user confirmation. |
| `listener_add` | name, protocol, listen, port, entry, cert, key, path, src_ip_header, idle_timeout, enabled, description, apply, approval | write | yes | Write operation; requires user confirmation. |
| `listener_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `listener_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `fallback_add` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `fallback_update` | name, options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `fallback_delete` | name, apply, approval | write | yes | Write operation; requires user confirmation. |
| `hosts_update` | options, apply, approval | write | yes | Write operation; requires user confirmation. |
| `geo_update` | kind, url, categories, approval | write | yes | Write operation; requires user confirmation. |
| `geo_extract` | kind, category, approval | write | yes | Write operation; requires user confirmation. |
| `geo_rollback` | kind, backup, approval | write | yes | Write operation; requires user confirmation. |
| `geo_schedule_apply` | enabled, auto_time, auto_days, approval | write | yes | Write operation; requires user confirmation. |
| `cache_flush` | approval | write | yes | Write operation; requires user confirmation. |
| `log_clear` | type, approval | write | yes | Write operation; requires user confirmation. |
| `service_action` | action, approval | write | yes | Write operation; requires user confirmation. |
| `service_autostart` | enabled, approval | write | yes | Write operation; requires user confirmation. |
| `mcp_set_enabled` | enabled, approval | write | yes | Enable/disable MCP integration: deploy or remove this plugin's declaration and hints (does not restart mosdns). |
| `core_update` | approval | write | yes | Start a background core upgrade: download and verify the official core, back up the old binary, atomically replace `/usr/bin/mosdns` and restart; restore the old binary automatically if startup fails (configuration unaffected). |
| `core_config_update` | version_url, update_urls, approval | write | yes | Save the core version-check URL and download link templates; does not restart mosdns. |

## MCP integration (optional)

### Enablement and deployment

MCP integration is controlled by the `MCP integration (optional)` sub-section of the LuCI configuration page (the `mcp` section of `/etc/config/mosdns`, disabled by default) and shares the same `mosdns` rpcd/ubus methods as LuCI.

- **Runtime requirements**: using MCP requires `mcpd` to be installed in the target firmware (it provides `/usr/sbin/mcpd` and `/usr/share/mcp/plugins`); `mcp-hints-core` supplies shared hints/ACL and is recommended. This package neither includes nor reimplements the MCP service.
- **Visibility on the configuration page**: the `Enable MCP integration` switch is shown only when `mcpd` is actually detected; otherwise the whole section is hidden and cannot be enabled through the backend. The page refreshes the status every 5 seconds, so if the MCP module is installed or removed later while the page is open, the switch appears or disappears accordingly (reloading the page also works).
- **Build sub-option**: in menuconfig, the `luci-app-mosdns` sub-option `Include MCP integration (mcpd + mcp-hints-core)` is disabled by default and only controls whether these two runtime packages are built into the firmware. If it is not selected, the MCP packages can still be installed later with the target package manager and then enabled on the configuration page.
- **Enabling**: tick `Enable MCP integration` in LuCI → mosdns → Configuration and save. The backend will:
  1. write `enabled '1'` in the `mcp` section of `/etc/config/mosdns`;
  2. deploy `/usr/share/mosdns/mcp/plugins/mosdns.json` to `/usr/share/mcp/plugins/mosdns.json`;
  3. deploy `/usr/share/mosdns/mcp/hints/mosdns.json` to `/usr/share/mcp/hints/core/mosdns.json` (only if `/usr/share/mcp/hints/core` exists);
  4. ask mcpd to reload tool declarations (without restarting mosdns).
- **Disabling**: untick and save; `enabled '0'` is written and both active files are removed.
- You can also query the state with the backend method `mcp_status` or toggle it with `mcp_set_enabled` (once MCP is enabled this tool is visible too, and the write operation requires confirmation; before enabling, this plugin's tool declarations do not appear in `tools/list`).
- The switch only deploys/removes this plugin's own declarations and hints; it does not modify the mcpd configuration or install ACL rules automatically.

### Tool table (67 tools: 24 read-only + 43 write; generated by `tools/gen_mcp.py`)

| MCP tool | readonly | ubus method | Confirm | Description |
| --- | --- | --- | --- | --- |
| `mosdns.status` | true | `mosdns.status` | — | Read service state, version, configuration summary, metrics and upstream health. |
| `mosdns.version` | true | `mosdns.version` | — | Read the mosdns version and plugin version. |
| `mosdns.config_get` | true | `mosdns.config_get` | — | Read the UCI configuration and summary (secrets redacted). |
| `mosdns.config_yaml` | true | `mosdns.config_yaml` | — | Preview the mosdns YAML that will be generated. |
| `mosdns.config_validate` | true | `mosdns.config_validate` | — | Validate the UCI configuration. |
| `mosdns.backups_list` | true | `mosdns.backups_list` | — | List configuration backups. |
| `mosdns.upstream_list` | true | `mosdns.upstream_list` | — | List upstream groups and servers. |
| `mosdns.upstream_test` | true | `mosdns.upstream_test` | — | Test upstream reachability and latency (read-only, but accesses the network). |
| `mosdns.dns_query` | true | `mosdns.dns_query` | — | Single-domain DNS query test (read-only, but accesses the network). |
| `mosdns.rule_list` | true | `mosdns.rule_list` | — | List domain/IP rule sets. |
| `mosdns.rule_preset_list` | true | `mosdns.rule_preset_list` | — | List built-in rule presets. |
| `mosdns.sequence_list` | true | `mosdns.sequence_list` | — | List sequences and steps. |
| `mosdns.sequence_effective` | true | `mosdns.sequence_effective` | — | Preview the final effective pipeline. |
| `mosdns.step_list` | true | `mosdns.step_list` | — | List steps. |
| `mosdns.listener_list` | true | `mosdns.listener_list` | — | List listeners. |
| `mosdns.fallback_list` | true | `mosdns.fallback_list` | — | List fallback definitions. |
| `mosdns.geo_status` | true | `mosdns.geo_status` | — | Show geo data and categories. |
| `mosdns.cache_stats` | true | `mosdns.cache_stats` | — | Read cache and runtime metrics. |
| `mosdns.log_read` | true | `mosdns.log_read` | — | Read and filter logs. |
| `mosdns.log_export` | true | `mosdns.log_export` | — | Export log text (truncated to 1 MiB). |
| `mosdns.service_status` | true | `mosdns.service_status` | — | Read service and configuration state. |
| `mosdns.mcp_status` | true | `mosdns.mcp_status` | — | Query the MCP integration switch, framework directories and deployment status. |
| `mosdns.core_status` | true | `mosdns.core_status` | — | Read core-upgrade task state, progress, backup and error, plus worker/curl/unzip/architecture information. |
| `mosdns.core_check` | true | `mosdns.core_check` | — | Check local and online mosdns versions (read-only but accesses the network). |
| `mosdns.config_update` | false | `mosdns.config_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.config_apply` | false | `mosdns.config_apply` | confirm | Write operation; requires user confirmation. |
| `mosdns.config_rollback` | false | `mosdns.config_rollback` | confirm | Write operation; requires user confirmation. |
| `mosdns.config_replace` | false | `mosdns.config_replace` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_add` | false | `mosdns.upstream_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_update` | false | `mosdns.upstream_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_delete` | false | `mosdns.upstream_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_server_add` | false | `mosdns.upstream_server_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_server_update` | false | `mosdns.upstream_server_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.upstream_server_delete` | false | `mosdns.upstream_server_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_add` | false | `mosdns.rule_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_update` | false | `mosdns.rule_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_delete` | false | `mosdns.rule_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_add_items` | false | `mosdns.rule_add_items` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_remove_items` | false | `mosdns.rule_remove_items` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_import` | false | `mosdns.rule_import` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_preset_apply` | false | `mosdns.rule_preset_apply` | confirm | Write operation; requires user confirmation. |
| `mosdns.rule_from_geo` | false | `mosdns.rule_from_geo` | confirm | Write operation; requires user confirmation. |
| `mosdns.sequence_add` | false | `mosdns.sequence_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.sequence_update` | false | `mosdns.sequence_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.sequence_delete` | false | `mosdns.sequence_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.step_add` | false | `mosdns.step_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.step_update` | false | `mosdns.step_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.step_delete` | false | `mosdns.step_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.step_move` | false | `mosdns.step_move` | confirm | Write operation; requires user confirmation. |
| `mosdns.listener_add` | false | `mosdns.listener_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.listener_update` | false | `mosdns.listener_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.listener_delete` | false | `mosdns.listener_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.fallback_add` | false | `mosdns.fallback_add` | confirm | Write operation; requires user confirmation. |
| `mosdns.fallback_update` | false | `mosdns.fallback_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.fallback_delete` | false | `mosdns.fallback_delete` | confirm | Write operation; requires user confirmation. |
| `mosdns.hosts_update` | false | `mosdns.hosts_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.geo_update` | false | `mosdns.geo_update` | confirm | Write operation; requires user confirmation. |
| `mosdns.geo_extract` | false | `mosdns.geo_extract` | confirm | Write operation; requires user confirmation. |
| `mosdns.geo_rollback` | false | `mosdns.geo_rollback` | confirm | Write operation; requires user confirmation. |
| `mosdns.geo_schedule_apply` | false | `mosdns.geo_schedule_apply` | confirm | Write operation; requires user confirmation. |
| `mosdns.cache_flush` | false | `mosdns.cache_flush` | confirm | Write operation; requires user confirmation. |
| `mosdns.log_clear` | false | `mosdns.log_clear` | confirm | Write operation; requires user confirmation. |
| `mosdns.service_action` | false | `mosdns.service_action` | confirm | Write operation; requires user confirmation. |
| `mosdns.service_autostart` | false | `mosdns.service_autostart` | confirm | Write operation; requires user confirmation. |
| `mosdns.mcp_set_enabled` | false | `mosdns.mcp_set_enabled` | confirm | Enable/disable MCP integration: deploy or remove this plugin's declaration and hints (does not restart mosdns). |
| `mosdns.core_update` | false | `mosdns.core_update` | confirm | Start a background core upgrade: replace `/usr/bin/mosdns` and restart the service, rolling back automatically on startup failure (dangerous operation). |
| `mosdns.core_config_update` | false | `mosdns.core_config_update` | confirm | Save the core version-check URL and download link templates (does not restart mosdns). |

All write tools carry `confirm` in the suggested ACL; their descriptions explicitly state the impact and declare an optional `approval` field (return the approval id after confirmation). Write operations such as `config_update` default to `apply=true`, which validates, backs up, renders and restarts mosdns; only `mcp_set_enabled` and `core_config_update` do not restart mosdns, while `core_update` replaces `/usr/bin/mosdns` and restarts the service (rolling back automatically if startup fails). `config_update` also supports the `version_url`/`update_urls` fields of the `core` section.

### Enabling ACLs (explicit administrator import)

The suggested ACL files are shipped in the staging directory and are **not** installed automatically by the MCP switch or postinst:

```sh
# 1) Check the suggested rules (read and write groups are separate)
mcp-acl-import check /usr/share/mosdns/mcp/acl/90-mosdns-read.acl
mcp-acl-import check /usr/share/mosdns/mcp/acl/90-mosdns-write.acl
# 2) Install the read-only rules (tool calls are unauthorized until the matching ACL is installed)
mcp-acl-import add /usr/share/mosdns/mcp/acl/90-mosdns-read.acl mosdns-read
# 3) When write operations are needed, explicitly install the write rules (all carry confirm)
mcp-acl-import add /usr/share/mosdns/mcp/acl/90-mosdns-write.acl mosdns-write
```

All write rules carry `confirm`: the first call returns a pending approval id without executing; after the administrator approves it on the device, retry with the same arguments plus `"approval": "<approval-id>"`. Approval is single-use:

```sh
mcpd --approvals
mcpd --approve <approval-id>
mcpd --deny <approval-id>
```

Example MCP client (stdio) configuration:

```json
{
  "mcpServers": {
    "openwrt": { "command": "/usr/sbin/mcpd", "args": ["-f"] }
  }
}
```

### Boundaries and test coverage

- The full tool name is `mosdns.<tool>`, mapped to the same-named short method on ubus object `mosdns`; the MCP ACL subject is `object: "plugin.mosdns"`, `method: "<short method name>"`. This package only provides tool declarations, hints, suggested ACLs and the rpcd backend.
- Hints provide only semantic summaries and read-only/destructive annotations; they do not affect permissions.
- `MCPD_HOST=/path/to/mcpd-host python3 tests/mcp_e2e_test.py` tests the protocol, tool list, ACL groups, schema validation and confirmation flow against this repository's tool declarations and ACL files; results are in the test record below.
- The development environment has no real mcpd/ubus daemon, so switch deployment, ACL import, approval confirmation and mcpd tool-list reload on a real device must be verified with the steps above. The repository tests cover the mapping between the tool declarations/ACL groups (24 read + 43 write confirm) and the 67 backend methods.

## Testing

Prepare the following tools yourself: `ucode` (with `fs`/`uci`/`ubus` modules), `mosdns` 5.3.3, `gcc`, `python3`, and an mcpd executable for the MCP protocol tests (specified via `MCPD_HOST=/path/to/mcpd-host`, or put `mcpd-host`/`mcpd` in `PATH`).

```sh
# 1) MCP protocol/ACL/approval E2E
MCPD_HOST=/path/to/mcpd-host python3 tests/mcp_e2e_test.py

# 2) Configuration-page MCP switch visibility / core-upgrade UI logic tests (Node, 5 scenarios)
node tests/mcp_ui_test.js

# 3) Build the C helper (also exercises geo parsing/query subcommands)
cc -O2 -std=c11 -D_GNU_SOURCE -o /tmp/mosdns-helper src/mosdns-helper.c
# 3) Generator/backend host smoke tests used temporary directories to replace /etc paths,
#    UCI JSON stubs and a mock init; that one-off harness is not distributed in this repository.
#    The coverage and results are listed in the verification record below.
```

Development verification record (2026-12-20):

- `ucode -c` syntax checks: `root/usr/share/mosdns/lib.uc`, `render.uc`, `core-update.uc`, and `root/usr/share/rpcd/ucode/mosdns` passed import checks with host ucode + module stubs; backend top-level load `==> exit 0`.
- Backend host smoke test (temporary paths + UCI JSON stubs + mock init): `config_get/config_validate/config_yaml/backups_list/upstream_list/rule_list/sequence_effective/listener_list/fallback_list/geo_status/cache_stats/service_status/log_read/rule_preset_list` all returned `ok=true` (without a service, `cache_stats` returns a readable error); `config_update` changing cache succeeded while illegal options/log levels were rejected; rule-set/step creation, `rule_add_items`, `sequence_effective` passed; DoH without a certificate is allowed (mosdns allows plain HTTP); `config_replace` removing a referenced rule set was blocked by validation; log reading returned 2 lines with password/token redacted, query filtering returned 1 line, and `log_clear query` cleared only query lines while keeping service lines.
- Backend full apply (mock init + real mosdns 5.3.3 amd64): `config_update(apply=true)` returned `ok=true, applied=true`; `service_status.running=true`, PID present, `deployed=true`; `service_action(stop)` succeeded. The generated YAML was validated with `timeout 3 mosdns start`, returning **124** (process stayed running, `main config loaded`), so the configuration was accepted by 5.3.3.
- geo: `geo_update(kind=geosite)` succeeded when a local HTTP server provided `dlc.dat`; `geo_status` showed 1563 categories with `valid=true`; `geo_extract(cn)` produced 6858 lines and `geolocation-!cn` 25194 lines; a non-existent category returned a readable error. geo updates use an http/https URL whitelist (`file://` is rejected).
- Core-upgrade host test (mock init + real mosdns 5.3.3 amd64): `core_status` returned `worker=true, curl=true, unzip=true, arch=amd64`; `core_check` resolved `online=v5.3.4` from the latest GitHub release with `local=v5.3.3` and `update_available=true`; `core_config_update` accepted valid templates and rejected `file://`, invalid placeholders and more than 8 URLs; `core_update` downloaded `mosdns-linux-amd64.zip` in the background, verified version/ELF architecture, backed up the old binary and atomically replaced it; `core_status` reached `done` and the new core reported `v5.3.4`; a simulated new-core startup failure automatically restored the old `v5.3.3` binary and restarted. Only one `core-before-upgrade.bin` backup is kept before the upgrade and it is removed after success or a successful rollback (old multi-copy backups are cleaned on the next upgrade; if rollback fails the single backup is kept); the generated YAML contains no `core` section, and `config_get.core_defaults` returns the built-in default `version_url` plus 2 `update_urls`.
- MCP: `python3 tests/mcp_e2e_test.py` → **25 checks, 0 failures** (all 67 tools appear in `tools/list`, read/write ACL groups and the confirmation flow pass; see above).
- MCP optional switch host test (temporary paths + UCI JSON stubs + mock init): initial `mcp_status` is `enabled=false, framework.available=true, staged=true, deployed=false`; `mcp_set_enabled(true)` successfully deploys plugin/hints with `ready=true` and contents identical to staging; repeated enable is idempotent; `mcp_set_enabled(false)` removes both active files; after removing the framework plugin directory or `/usr/sbin/mcpd`, `framework.available=false` and enabling fails with a readable error while UCI rolls back to `enabled=false`; `config_replace` changing `mcp.enabled` also deploys/removes active files; generated YAML does not contain an `mcp` section. The rpcd argument whitelist and `mcp_status`/`mcp_set_enabled` entries in the ACL JSON were also checked.
- Configuration-page MCP visibility and core-upgrade UI logic (`node tests/mcp_ui_test.js`): 5 scenarios passed—when `framework.available=false` the MCP card is not mounted and Save does not call `mcp_set_enabled`; with polling, installing/uninstalling MCP makes the switch appear/disappear/reappear with the correct checked state; when available, ticking and saving triggers `mcp_set_enabled(true)`; when `core_check` succeeds, local/online versions are shown and the button appears when an update is available, and clicking it calls `core_update`; when `core_check` fails, nothing is shown and no error is raised.
- Build verification: see "Build verification" below.

## Build verification

The following is one actual compile record during development (ImmortalWrt source tree, `aarch64_cortex-a53` target); other architectures use the target cross compiler through the same flow. This plugin is not limited to a target architecture:

```sh
cd <OpenWrt source root>
GOPROXY=https://goproxy.cn,direct \
  make package/fg/luci-app-mosdns/compile V=s CONFIG_PACKAGE_luci-app-mosdns=y \
  CONFIG_PACKAGE_luci-i18n-mosdns-zh-cn=y
```

- Result: exit code 0; produced `bin/packages/aarch64_cortex-a53/base/luci-app-mosdns-1.0.0-r8.apk` (93,457 bytes, completed 2026-12-21 02:50 CST, including official core upgrade, the executable core-upgrade worker, 67 rpcd/MCP methods, 375 translation msgids and the target-ucode `run_argv` compatibility fix; `PKG_RELEASE=8`), plus the translation package generated by luci.mk, `luci-i18n-mosdns-zh-cn-0.apk` (8,664 bytes, containing `luci-app-mosdns.zh-cn.lmo`, also under the `base` directory). English uses the source msgids, so LuCI does not generate an en language sub-package; the repository keeps `po/en/luci-app-mosdns.po` for reference/proofreading.
- Additional **x86_64 real-device verification** (OpenWrt 25.12-SNAPSHOT, kernel 6.18.55, 2026-12-21): a separate x86 source tree built `mosdns-5.3.3-r1.apk` (6,631,927 bytes) from the official static `mosdns-linux-amd64.zip` (v5.3.3), plus `luci-app-mosdns-1.0.0-r8.apk` (93,136 bytes) and `luci-i18n-mosdns-zh-cn-0.apk` (8,662 bytes). After installing on the x86_64 test device with `apk add --allow-untrusted --force-missing-repositories`, `ubus call mosdns version`, config render/validation, service start/stop/status, and the rule/upstream/sequence/geo/cache/log methods were all exercised successfully. With real mcpd 0.1.0, `tools/list` returned all 67 `mosdns.*` tools; an unauthorised `mosdns.version` call was refused (`operation refused by policy`); after importing the read and write ACL libraries with `mcp-acl-import add`, read tools succeeded and a write tool was first staged for approval, then succeeded after `mcpd --approve <id>` and a retry carrying `approval`. The temporary ACL libraries were removed and MCP was disabled after testing (active plugin/hints files deleted). `acl/core` was not modified.
- Compatibility fix: on the x86_64 target, ucode's `fs.popen(array)` silently returned empty; r8 changed the rpcd backend's `run_argv` to POSIX single-quote every argument and call `popen` with a command string (implemented by `shell_quote` in `root/usr/share/rpcd/ucode/mosdns`). Arguments containing quotes, spaces and injection characters were tested. Upgrade r7 installations to r8 or newer.
- The first build failed while downloading Go modules for the `package/feeds/packages/mosdns` dependency (`proxy.golang.org` returned `EOF`); after setting `GOPROXY=https://goproxy.cn,direct`, both the dependency and the main package compiled (no existing package Makefile was modified).
- No C compiler warnings; only LuCI CSSTidy notices for newer CSS3 properties (`gap`/`grid-template-columns`) appeared, and those properties are preserved in the packaged CSS.
- Package contents: default UCI, uci-defaults, `/usr/sbin/mosdns-helper` (ELF 64-bit ARM aarch64, musl dynamic linking, built with the target toolchain), the rpcd ucode backend, 9 JS/CSS files generated by luci.mk, menus/ACLs, `lib.uc`/`render.uc`/`core-update.uc`, and the MCP plugin JSON, hints and ACL suggestion files under `/usr/share/mosdns/mcp/`; it does **not** include active files under `/usr/share/mcp/` by default (they are deployed by the backend after enabling).
- kconfig check: `luci-app-mosdns` selects `PACKAGE_mosdns`, `PACKAGE_rpcd`, `PACKAGE_rpcd-mod-ucode`, `PACKAGE_ucode` (and the fs/uci/ubus modules), `PACKAGE_curl`, `PACKAGE_unzip`, `PACKAGE_ca-bundle`; in a full firmware image, selecting only `luci-app-mosdns` is enough—dependencies are selected automatically and no other menu selections are needed before running `make`.
- menuconfig sub-option check: after the build, `tmp/.config-package.in` contains `config PACKAGE_luci-app-mosdns_INCLUDE_MCP` / `depends on PACKAGE_luci-app-mosdns` / `bool "Include MCP integration (mcpd + mcp-hints-core)"` / `default n`, with `select PACKAGE_mcpd if PACKAGE_luci-app-mosdns_INCLUDE_MCP` and `select PACKAGE_mcp-hints-core if PACKAGE_luci-app-mosdns_INCLUDE_MCP`. The build tree used here did not include the `mcpd`/`mcp-hints-core` packages, so package scanning printed two "dependency does not exist" warnings; this build kept the sub-option disabled (default n) and was unaffected. Once those two packages are available in the target tree, selecting the sub-option under `luci-app-mosdns` builds the MCP runtime into the firmware; alternatively, install the MCP packages separately later and enable it on the configuration page (the switch is shown based on actual installation).
- Architecture portability: the source/scripts contain no architecture branches and `src/Makefile` uses the target cross compiler. Only the `aarch64_cortex-a53` build above is recorded here; other architectures can be built with the same flow (not individually tested).

## Known limitations

1. YAML/runtime verification has been completed on an amd64 host and on the x86_64 test device (mosdns 5.3.3 with real mcpd); aarch64 has completed cross-compilation and host validation, but r8 was not smoke-tested on an XG2010G device before delivery (the source/scripts contain no architecture-specific logic; the helper is C11).
2. mosdns 5.3.3 has no configuration hot reload: applying configuration restarts the process and causes a brief DNS interruption. A failed restart automatically rolls back the YAML, while the UCI rollback only happens on the apply-failure path (a backup has been written).
3. There are no fields for cache negative TTL or prefetch (see above), and the UI does not offer non-existent switches.
4. Rule-page export only exports the inline `exps` of a rule set and does not read/export external rule-file contents; external files are produced by geo extraction or maintained manually, and the backend only validates paths against the whitelist.
5. Upstream latency tests do not cover quic/h3; they are active probes (sending DNS queries over UDP/TCP or probing TLS TCP connect) and are not continuous health checks.
6. Log viewing depends on file logging; when `log_file` is empty, reading/exporting is unavailable. Line filtering is string matching and does not parse complex structures; very large logs only take the tail (2 MiB read / 1 MiB export).
7. geo dat files must be standard V2Ray GeoSite/GeoIP format (`dlc.dat` is GeoSite, `geoip.dat` is GeoIP); other formats such as sing-box rule-sets are not supported. Downloads depend on `curl` and network reachability; rolling back geo data does not automatically regenerate rule-set files (extracted text files remain, but may be from an older version and must be re-extracted).
8. Optional MCP integration is off by default and depends on the target firmware providing mcpd and mcp-hints-core; enabling/disabling only deploys or removes this plugin's declaration and hints and does not install ACL rules. On the x86_64 test device (real mcpd 0.1.0) we verified `tools/list`, default denial, the read ACL, the write-ACL confirm + approve flow, and tool reload after ACL changes; ACL suggestions require an administrator to import them explicitly with `mcp-acl-import`. A resident mcpd daemon reloads immediately; a stdio-spawned session loads ACLs at startup. `acl/core` is unchanged.
9. Without cert/key, a DoH listener is plain HTTP per mosdns semantics; for HTTPS, provide cert/key in the listener (dot/doq require them).

## License

The **original parts** of this project are licensed under **MITNC-1.0** (`MIT + NO CLAUDE License`): MITNC-1.0 adds an exclusion clause for Anthropic, PBC, its affiliates, representatives and automated systems (including Claude and similar) on top of MIT-style permissive terms, and retains the corresponding text and data mining rights. The SPDX identifier is `LicenseRef-MITNC-1.0`; the full text is in [LICENSE](LICENSE).

- MITNC-1.0 is not an OSI-approved open source license and GitHub may classify it as Other; third-party dependencies (mosdns, LuCI, etc.) retain their own licenses, and this repository's license covers only its original code.
- Because MITNC-1.0 already contains MIT-style terms plus the exclusion clause, this repository does not provide a separately selectable plain MIT license file, so that excluded parties cannot avoid the exclusion by choosing MIT.
- This description is informal and is not legal advice.
