# luci-app-mosdns

**简体中文** | [English](README.en.md)

OpenWrt / ImmortalWrt 的 **mosdns 5.3.3** LuCI 管理插件，提供概览、配置、上游、规则、流水线、
geo 数据、缓存/日志、服务控制与官方核心升级。MCP 集成是**可选功能**，默认关闭，在 LuCI 配置页启用后才会向
MCP 框架部署本插件的工具声明与 hints，让 LuCI 页面与 MCP 客户端共用同一套 rpcd/ubus 后端。

- 开发基线：以 ImmortalWrt 与 OpenWrt 主线进行开发；其他分支/衍生项目未测试
- 兼容性：源码与脚本不含架构相关逻辑，默认适用于 OpenWrt 支持的各目标架构；包管理格式随目标分支的 apk/opkg 机制
- 运行依赖：`luci-base`、`rpcd`、`rpcd-mod-ucode`、`ucode`（含 `ucode-mod-fs/uci/ubus`）、`mosdns`（5.3.3）、`curl`、`unzip`、`ca-bundle`（Makefile `LUCI_DEPENDS` 自动拉起；`curl`/`unzip` 用于 geo 与核心升级下载解压）
- 核心升级：配置页打开时后台检测在线 mosdns 版本（失败静默），显示本地/在线版本差异并可点击 `Update core version` 升级；默认从 GitHub 官方 Release 的 `mosdns-linux-${arch}.zip` 下载最新核心，校验版本与 ELF 架构，备份旧二进制后原子替换并重启，启动失败自动回滚（`curl` + `unzip`；支持自定义 URL 模板）
- MCP 构建子选项（menuconfig 可选）：`Include MCP integration (mcpd + mcp-hints-core)`，**默认不选**；勾选后才会把 `mcpd` 与 `mcp-hints-core` 拉入固件。本包始终携带 staging 声明，便于后续单独安装 MCP 包后启用
- MCP 运行依赖（可选，**由目标固件另外提供**）：`mcpd` 必需（提供 `/usr/sbin/mcpd` 与 `/usr/share/mcp/plugins`），`mcp-hints-core` 提供公共 hints/ACL（建议安装）；本包不重复实现 MCP 服务

## 架构 / Architecture

```
LuCI 浏览器（JS view / form / rpc，全部走 LuCI 原生通道）
   │  ubus / rpcd（LuCI 会话 ACL）
   ▼
rpcd-mod-ucode 对象 "mosdns"  (/usr/share/rpcd/ucode/mosdns)
   ├── UCI /etc/config/mosdns        ← 唯一真相来源
   ├── /usr/share/mosdns/lib.uc      ← 校验 + 渲染 mosdns 5.3.3 YAML
   ├── /etc/mosdns/config.yaml       ← 原子写入 + 自动备份 + 失败回滚
   ├── mosdns-helper（C）            ← DNS 查询 / TCP 探测 / geo dat 解析
   ├── /etc/init.d/mosdns（procd）   ← start/stop/restart/reload/enable/disable
   ├── /usr/share/mosdns/core-update.uc ← 后台核心升级 worker（下载/校验/替换/回滚）
   ├── /etc/mosdns/backups/core-before-upgrade.bin ← 升级前临时备份（仅 1 份，成功后删除）
   ├── /etc/mosdns/geo/              ← geosite/geoip dat 与提取出的 txt 规则
   └── mosdns HTTP API (/metrics, /plugins/<tag>/flush) + 日志文件

可选 MCP 集成（LuCI 配置页 mcp 开关，默认关闭）
MCP 客户端 → mcpd → ubus "mosdns"（与 LuCI 共用同一后端方法）
启用时：/usr/share/mosdns/mcp/ 下的工具声明与 hints 部署到 /usr/share/mcp/
```

LuCI 与 MCP 两条入口共用同一组 rpcd/ubus 方法与 UCI 唯一真相，不重复实现业务逻辑。是否启用 MCP
由 `mosdns.mcp` 配置决定：启用时后端把工具声明与 hints 部署到 MCP 框架路径，停用时移除；ACL 建议
文件不会被自动安装，需管理员显式导入。rpcd ACL 控制 LuCI 登录用户权限，MCP ACL 控制 MCP 工具权限。

## 目录结构

```
luci-app-mosdns/
├── Makefile                                  luci.mk 包定义
├── README.md / README.en.md                  中文 / English README
├── LICENSE                                   MITNC-1.0 许可文本
├── src/                                      mosdns-helper.c + src/Makefile（交叉编译）
├── root/
│   ├── etc/config/mosdns                     默认 UCI 配置
│   ├── etc/uci-defaults/90_luci-app-mosdns   安装后渲染初始 YAML
│   ├── usr/share/rpcd/ucode/mosdns           rpcd/ubus 后端（67 个方法）
│   ├── usr/share/rpcd/acl.d/luci-app-mosdns.json   LuCI ACL（read/write 分离）
│   ├── usr/share/luci/menu.d/luci-app-mosdns.json  LuCI 菜单
│   ├── usr/share/mosdns/{lib.uc,render.uc,core-update.uc}  校验/YAML 生成器、初始化渲染器与核心升级 worker
│   ├── usr/share/mosdns/mcp/plugins/mosdns.json   随包的 MCP 工具声明（默认不部署）
│   ├── usr/share/mosdns/mcp/hints/mosdns.json     随包的 MCP hints（默认不部署）
│   └── usr/share/mosdns/mcp/acl/90-mosdns-{read,write}.acl  MCP ACL 建议（需显式导入）
├── htdocs/luci-static/resources/view/mosdns/  7 个 LuCI 视图 + common.js + style.css
├── po/{templates,zh_Hans,en}/                 375 条 msgid 的翻译
├── tools/{gen_mcp.py,gen_po.py,zh_Hans.json}  工具声明/翻译生成器
└── tests/                                     MCP 集成协议/ACL/确认流程测试与配置页 MCP 显隐 / 核心升级 UI 测试
```

## 功能清单

1. **概览**：服务状态、PID/运行时间/内存、mosdns 与插件版本、监听端口、生效配置摘要、
   查询总数/QPS/缓存命中率/延迟/上游健康（读取 mosdns `/metrics` 后由 rpcd 返回）、
   dnsmasq 53 端口冲突提示（只提示，不修改 dnsmasq 配置）。
2. **配置管理**：日志级别/输出/生产模式、API 与 metrics 监听、UDP/TCP/DoT/DoH/DoQ 监听器、
   缓存大小/lazy TTL/dump/TTL 调整（fix/range）、ECS、bootstrap、上游转发组
   （UDP/TCP/DoT/DoH/DoQ/`tcp+pipeline`/`tls+pipeline`/`h3`，并发、SOCKS5、bind_to_device、
   fallback 主备与阈值）、hosts、域名/IP 规则集、sequence 流水线与步骤、
   修改前校验、保存前自动备份、应用/重载/重启、备份列表与回滚、YAML 预览。
3. **规则管理**：域名 full/domain/keyword/regexp 与 CIDR/IP 规则集增删改、启停、
   单条增删、批量导入（≤2 MiB / 20000 行）、规则页导出内联表达式、优先级（step order）
   上下移动、内置「国内/国外分流」模板（`rule_preset_apply`）、从 geo 分类生成规则集、
   最终生效规则预览（`sequence_effective`）。
4. **上游与测速**：多上游组与服务器 CRUD、UDP/TCP 真实 DNS 查询测速（monotonic 计时）、
   TLS/HTTPS TCP 连通性探测、单域名查询测试（rpcd 调用 C helper，前端不直连）。
5. **geo 数据管理**：查看 geosite/geoip dat 版本状态、大小、类别数与类别列表；
   HTTP/HTTPS 下载/更新、自定义 URL、校验后替换、备份（可回滚）、按类别提取为
   `/etc/mosdns/geo/<kind>/<slug>.txt`；自动更新定时任务（写入 `/etc/crontabs/root` 标记块）。
6. **缓存与日志**：命中统计与清空（调用 mosdns API `/plugins/<cache_tag>/flush`）；
   服务日志/查询日志读取、行数/级别/关键字过滤、导出（≤1 MiB）、清空；敏感信息脱敏。
7. **服务控制**：启动/停止/重启/重载、开机自启、状态指示、配置自检、生效 YAML 是否最新；
   53 端口与 dnsmasq 冲突提示。
8. **UI/国际化**：原生 LuCI JS 风格，加载/失败重试/空状态提示，中文 + 英文 PO，手机宽度适配。
9. **安全**：所有写入经后端校验（rpcd 参数严格白名单，ucode 再校验），路径白名单，原子写入，
   重启失败自动回滚，命令均用 argv 数组调用（无 shell 拼接），YAML 不暴露给浏览器直接写，
   socks5 等凭据在响应与日志中脱敏，ACL 最小权限。
10. **核心升级**：配置页打开时后台检测在线版本（`version_url`，失败静默）；检测成功时显示本地与在线版本号，
    有新版本才显示 `Update core version` 按钮。后端从 `core.update_urls` 的 URL 模板（默认 GitHub 官方
    `releases/latest/download/mosdns-linux-${arch}.zip` 与 `releases/download/${version}/...`，占位符
    `${arch}`/`${Arch}`/`${version}`/`${latest_ver}`）下载 zip，`unzip` 提取 mosdns 后校验版本与 ELF
    架构，备份当前 `/usr/bin/mosdns` 到 `/etc/mosdns/backups/core-before-upgrade.bin` 并原子替换，重启服务；新核心
    无法启动时自动恢复旧二进制并重启。升级在后台执行，状态通过 `core_status` 轮询，状态文件
    `/var/run/mosdns-core-update.json`；下载上限 64 MiB，升级前仅保留 1 份临时备份，升级成功后删除旧核心，
    启动失败回滚成功后也会清除该备份。
11. **可选 MCP 集成**：`/etc/config/mosdns` 的 `mcp` 段（默认关闭）控制是否向 MCP 框架部署本插件的
    工具声明与 hints；启用时部署 `/usr/share/mosdns/mcp/plugins/mosdns.json` 到
    `/usr/share/mcp/plugins/mosdns.json`，并部署 hints 到 `/usr/share/mcp/hints/core/mosdns.json`；
    停用时移除，切换不重启 mosdns。只有检测到 `mcpd` 实际安装（`/usr/sbin/mcpd` 与
    `/usr/share/mcp/plugins` 存在）时，LuCI 配置页才显示 `启用 MCP 集成` 开关；未安装时隐藏，后端也
    拒绝启用并回滚。menuconfig 勾选本包时有独立子选项 `Include MCP integration (mcpd + mcp-hints-core)`
    （默认不选），用于把 MCP 运行时一并编入固件。

### 明确的 mosdns 5.3.3 能力边界（不猜测字段）

- 5.3.3 的 cache 插件参数只有 `size`、`lazy_cache_ttl`、`dump_file`、`dump_interval`；
  **没有独立的负缓存 TTL 或预取（prefetch）配置项**。负响应是否缓存由 mosdns 内部逻辑决定，
  `lazy_cache_ttl` 提供过期后兜底应答（最接近预取/陈旧容灾的能力），UI 不伪造不存在的字段。
- 5.3.3 **不支持直接读取 geosite/geoip dat**，也没有 v2fly/geoip 的类别匹配器。
  本插件用 `mosdns-helper` 解析 V2Ray dat，提取为 `domain_set` / `ip_set` 的文本文件引用
  （`/etc/mosdns/geo/...`），再在 sequence 中用 `qname $set` / `resp_ip $set` 匹配。
- 5.3.3 的 forward 没有内置周期性健康检查；使用 `fallback`（primary/secondary/threshold/
  always_standby）做故障切换，上游测速是按需触发。
- quic/h3 上游只做配置与展示，不发送探测（内置 helper 无 QUIC 栈）；UDP/TCP 用真实 DNS 查询，
  tls/https 用 TCP 建连耗时。
- 修改 mosdns 配置生效需要重启进程（5.3.3 无配置热加载）；"重载"指 procd reload
  （stop/start），会有短暂 DNS 中断。

## UCI 配置字段（`/etc/config/mosdns`）

类型由 `config <type> '<section>'` 声明；list 字段请使用 `list`（单元素也必须保持 list）。
`description` 仅作说明，不输出到 YAML。`enabled=0` 的区段不会生成对应 mosdns 插件。

| 类型 | 字段（默认值） | 生成的 mosdns 配置 |
| --- | --- | --- |
| `main`（唯一） | `log_level=info`、`log_file=/tmp/mosdns.log`、`log_production=0`、`api_listen=127.0.0.1:9091`、`query_log=1` | `log.*`、`api.http`；`query_log=1` 时自动注入 `query_summary` 步骤 |
| `cache`（唯一） | `enabled=1`、`size=4096`、`lazy_cache_ttl=0`、`dump_file=`、`dump_interval=600`、`ttl_mode=off`、`ttl_fix=600`、`ttl_min=300`、`ttl_max=3600` | `cache` 插件（tag `__cache`）；`ttl_mode` 非 off 时注入 `ttl` 步骤 |
| `ecs`（唯一） | `enabled=0`、`forward=0`、`send=0`、`preset=`、`mask4=24`、`mask6=48` | `ecs_handler` 插件（tag `__ecs`）并自动注入 |
| `hosts`（唯一） | `enabled=1`、`entries`（list）、`files`（list，路径在 `/etc/mosdns/` 下） | `hosts` 插件（tag `__hosts`），自动注入 hosts 命中后 `has_resp → accept` |
| `geo`（唯一） | `enabled=1`、`geosite_url`（默认 v2fly domain-list-community `dlc.dat`）、`geoip_url`（默认 v2fly `geoip.dat`）、`auto_update=0`、`auto_time=04:00`、`auto_days=daily` | 不生成 YAML；控制 geo 下载/定时更新 |
| `mcp`（唯一） | `enabled=0`、`description=` | 不生成 YAML；控制是否把 `/usr/share/mosdns/mcp/` 下的工具声明与 hints 部署到 `/usr/share/mcp/` |
| `core`（唯一） | `version_url=https://github.com/IrineSistiana/mosdns/releases/latest`、`update_urls`（list，1~8 条，默认 GitHub 官方 zip 模板；空表示使用内置默认）、`description=` | 不生成 YAML；控制核心升级的在线版本检测与下载链接模板（`version_url` 只允许 `${arch}`/`${Arch}` 占位符；`update_urls` 允许 `${arch}`/`${Arch}`/`${version}`/`${latest_ver}`） |
| `set` | `enabled=1`、`kind=domain|ip`、`exps`（list：`full:`/`domain:`/`keyword:`/`regexp:` 或裸后缀；IP/CIDR）、`files`（list） | `domain_set` / `ip_set` 插件，tag 即 section 名 |
| `upstream` | `enabled=1`、`concurrent=0`（0=mosdns 默认 3，最大 3）、`socks5=`、`so_mark=0`、`bind_to_device=`、`bootstrap=`、`bootstrap_version=0` | `forward` 插件（tag 即 section 名），服务器取自 `upstream_server` |
| `upstream_server` | `group`（父 upstream 名）、`tag=`（默认 section 名）、`addr`（如 `udp://223.5.5.5`、`tcp://119.29.29.29:53`、`tls://dns.example:853`、`https://1.1.1.1/dns-query`、`quic://...`、`tcp+pipeline://...`、`tls+pipeline://...`、`h3://...`）、`dial_addr=`、`idle_timeout=0`、`enable_pipeline=0`、`enable_http3=0`、`insecure_skip_verify=0`、`socks5=`、`so_mark=0`、`bind_to_device=`、`bootstrap=`、`bootstrap_version=0` | 该 `forward` 的 `upstreams[]` 条目 |
| `fallback` | `enabled=1`、`primary`、`secondary`（插件 tag）、`threshold=500`（ms）、`always_standby=0` | `fallback` 插件 |
| `sequence` | `enabled=1`、`auto=0`（1=自动注入 `query_summary`、`metrics_collector`、`$__hosts`、`$__ecs`、`$__cache`、`has_resp→accept`、`ttl`） | `sequence` 插件，tag 即 section 名 |
| `step` | `enabled=1`、`sequence`（父 sequence）、`order=10`（升序，越小越先）、`matches`（list，如 `qname $set`、`qtype 1 28`、`has_resp`、`!qname keyword:ads`）、`exec`（如 `accept`、`reject`、`$forward_tag`、`ttl 60-3600`、`goto tag`） | 所属 `sequence` 的 `rules[]` |
| `listener` | `enabled=1`、`protocol=udp|tcp|dot|doh|doq`、`listen=127.0.0.1`、`port=5335`、`entry=main`（通常为 sequence tag）、`cert=`、`key=`、`path=/dns-query`、`src_ip_header=`、`idle_timeout=0` | udp→`udp_server`；tcp→`tcp_server`；dot→带 cert/key 的 `tcp_server`；doh→`http_server`（cert/key 可选，缺省为明文 HTTP）；doq→带 cert/key 的 `quic_server` |

校验规则要点：tag 必须匹配 `[A-Za-z0-9_.-]`；`files`/`cert`/`key` 等路径需在白名单目录
（`/etc/mosdns/` 的数据文件，TLS 证书允许 `/etc/`、`/usr/share/`、`/tmp/`）；
sequence 步骤引用的 `$tag` 必须存在且启用；监听端口在同一协议族上不能冲突；
TLS 的 dot/doq 必须有 cert+key；`log_file` 限制在 `/tmp/`、`/var/log/` 或 `/etc/mosdns/`。

默认配置提供 `main_seq`（国内域名走 `domestic` UDP/TCP，其余走 `overseas` DoH）以及
5335 端口 UDP/TCP 监听，**避免开箱占用 53 端口影响 dnsmasq**。需要接管 53 时请自行在
监听器里改为 53，或由用户在 LuCI 页面按提示处理 dnsmasq（本插件不自动修改 dnsmasq）。

## 文件与数据路径

| 路径 | 用途 |
| --- | --- |
| `/etc/config/mosdns` | UCI 唯一真相来源 |
| `/etc/mosdns/config.yaml` | 后端渲染生成，浏览器不直接写 |
| `/etc/mosdns/backups/` | `config-<ts>.yaml`、`uci-<ts>.cfg`、`geo-<kind>-<ts>.dat`（各保留最近 20 份）；`core-before-upgrade.bin`（升级前临时备份，仅 1 份；成功后删除，回滚成功后删除，回滚失败时保留） |
| `/etc/mosdns/geo/source/geosite.dat` | geosite 源文件（默认 dlc.dat 格式） |
| `/etc/mosdns/geo/source/geoip.dat` | geoip 源文件 |
| `/etc/mosdns/geo/geosite/<slug>.txt`、`geoip/<slug>.txt` | 提取后的规则文本（规则集 `files` 引用它们） |
| `/etc/mosdns/geo/state.json` | 更新时间与已提取类别记录 |
| `/etc/crontabs/root` | 自动更新任务，位于 `# BEGIN/END luci-app-mosdns geo-update` 标记块内 |
| `/var/run/mosdns_ui_stats.json` | QPS 计算用上次计数采样 |
| `/var/run/mosdns-core-update.json` | 核心升级任务状态（`state`/`progress`/`backup`/`error`），重启后丢失 |
| `/var/run/mosdns-core-update.request.json`、`/var/run/mosdns-core-update.lock` | 核心升级 worker 请求文件与并发锁（仅升级期间存在） |
| mosdns `log_file`（默认 `/tmp/mosdns.log`） | 服务日志与 query summary 日志 |
| `/usr/share/rpcd/ucode/mosdns` | rpcd/ubus 后端 |
| `/usr/share/mosdns/{lib.uc,render.uc}` | 生成器/安装初始化渲染器 |
| `/usr/share/mosdns/core-update.uc` | 后台核心升级 worker（下载/解压/ELF 校验/备份/替换/回滚） |
| `/usr/sbin/mosdns-helper` | DNS/geo 辅助程序（C，交叉编译） |
| `/usr/share/mosdns/mcp/plugins/mosdns.json` | 随包 MCP 工具声明（staging；默认不部署） |
| `/usr/share/mosdns/mcp/hints/mosdns.json` | 随包 MCP hints（staging；默认不部署） |
| `/usr/share/mosdns/mcp/acl/90-mosdns-{read,write}.acl` | MCP ACL **建议**文件，需人工导入后才生效 |
| `/usr/share/mcp/plugins/mosdns.json`、`/usr/share/mcp/hints/core/mosdns.json` | MCP 启用时部署的活动声明/提示；停用时移除 |

日志读取约束：`log_file` 为空（输出到 stdout）时无法从文件读取/导出/清空；
读取取尾部 ≤2 MiB，导出 ≤1 MiB，过滤支持 substring 与日志级别；`password`/`token`/`secret`/
`api_key` 以及 `socks5` 凭据等会脱敏为 `***`。

## 构建与安装

### 在 OpenWrt/ImmortalWrt 构建树中编译

把本目录放到构建树的包目录（例如 `package/feeds/<feed>/luci-app-mosdns`，或软链到某个 feed），
只需选中 `luci-app-mosdns`（其 `LUCI_DEPENDS` 会通过 kconfig 自动 select `mosdns` 等依赖），
无需再手动选择后端服务。其菜单下会出现子选项 `Include MCP integration (mcpd + mcp-hints-core)`
（默认不选）；勾选则把 MCP 运行时一并编入固件，不勾选时本包仍安装 staging MCP 声明，可在之后单独
安装 MCP 包再于配置页启用：

```sh
make package/<feed>/luci-app-mosdns/compile V=s CONFIG_PACKAGE_luci-app-mosdns=y
# 若已在 .config 中选中本包，可直接：
make package/<feed>/luci-app-mosdns/compile V=s
```

`src/Makefile` 会由 `luci.mk` 在 `Build/Compile` 阶段调用 `clean compile`，使用构建系统的
交叉编译器（`$(TARGET_CC)` / `$(TARGET_CFLAGS)`）生成 `mosdns-helper`，`install` 复制到
`$(DESTDIR)/usr/sbin/`。产物位于构建树的 `bin/packages/<arch>/.../`，包格式由目标分支的 apk/opkg 机制决定。

手动构建辅助程序（需要 gcc + Linux 头文件）：

```sh
make -C src
# 生成 src/mosdns-helper，可在 x86_64 主机上配合 ucode 与 mosdns 5.3.3 做验证
```

首次安装（uci-defaults）会用 UCI 生成 `/etc/mosdns/config.yaml`，替换 mosdns 包自带的
旧版示例配置（mosdns 5.3.3 已不兼容该示例）。`/etc/config/mosdns` 已加入 conffiles，
升级时会保留用户配置；`postinst` 清理 LuCI 索引缓存并 reload rpcd，同时在升级/安装后按
`mosdns.mcp.enabled` 同步活动 MCP 声明（默认关闭时移除旧的活动文件）。MCP 启用开关只在目标系统
实际安装了 `mcpd`（存在 `/usr/sbin/mcpd` 与 `/usr/share/mcp/plugins`）时才会在 LuCI 显示；缺少任一
条件时开关隐藏，后端启用请求返回可读错误并回滚 UCI 配置。

### 生成的配置是否有效

自测方法：把默认 UCI 经 `lib.build` 渲染为 YAML 后，用 mosdns 5.3.3 二进制执行
`mosdns start -c <yaml> -d <workdir>`；若 2~3 秒后仍在运行（`timeout` 返回 124）说明
配置加载成功。本仓库测试结果见下文「测试」。

## rpcd/ubus 后端方法（对象 `mosdns`）

所有方法通过 `rpcd-mod-ucode` 注册；`args` 严格按 rpcd 参数白名单声明，未声明参数会被 rpcd
直接拒绝（`ubus_rpc_session` 除外）。表中 “类型” 对应 LuCI ACL 的 read/write 分组；
MCP 侧所有 write 工具在建议 ACL 里都带 `confirm`。参数名取自 MCP schema（=`args` 键）；
写工具额外接受可选的 `approval`（MCP 确认流程重试时回传的审批号，rpcd 声明并忽略）。

| 方法 | 参数 | 类型 | MCP 需确认 | 说明 |
| --- | --- | --- | --- | --- |
| `status` | — | read | — | 读取服务状态、版本、配置摘要、指标与上游健康。 |
| `version` | — | read | — | 读取 mosdns 版本与插件版本。 |
| `config_get` | — | read | — | 读取 UCI 配置与摘要（密钥脱敏）。 |
| `config_yaml` | — | read | — | 预览将生成的 mosdns YAML。 |
| `config_validate` | config | read | — | 校验 UCI 配置。 |
| `backups_list` | — | read | — | 列出配置备份。 |
| `upstream_list` | — | read | — | 列出上游组与服务器。 |
| `upstream_test` | group, domain, timeout | read | — | 测试上游连通性与延迟（只读，但会访问网络）。 |
| `dns_query` | name, server, port, protocol, type, timeout | read | — | 单域名 DNS 查询测试（只读，但会访问网络）。 |
| `rule_list` | — | read | — | 列出域名/IP 规则集。 |
| `rule_preset_list` | — | read | — | 列出内置规则模板。 |
| `sequence_list` | — | read | — | 列出 sequence 与步骤。 |
| `sequence_effective` | sequence | read | — | 预览最终生效流水线。 |
| `step_list` | sequence | read | — | 列出步骤。 |
| `listener_list` | — | read | — | 列出监听器。 |
| `fallback_list` | — | read | — | 列出 fallback 定义。 |
| `geo_status` | — | read | — | 查看 geo 数据与类别。 |
| `cache_stats` | — | read | — | 读取缓存与运行指标。 |
| `log_read` | type, lines, filter, level | read | — | 读取并过滤日志。 |
| `log_export` | type, filter, level | read | — | 导出日志文本（1MiB 截断）。 |
| `service_status` | — | read | — | 读取服务与配置状态。 |
| `mcp_status` | — | read | — | 查询 MCP 集成开关、框架目录与部署状态。 |
| `core_status` | — | read | — | 读取后台核心升级状态（idle/starting/downloading/verifying/installing/restarting/done/failed）、进度、备份与错误，以及 worker/curl/unzip 可用性与检测到的 CPU 架构。 |
| `core_check` | — | read | — | 检测本地与在线 mosdns 版本（访问网络）；返回 `local`/`online`/`update_available`，失败返回可读错误（LuCI 页面静默）。 |
| `config_update` | section, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `config_apply` | restart, approval | write | yes | 写操作，需用户确认。 |
| `config_rollback` | backup, approval | write | yes | 写操作，需用户确认。 |
| `config_replace` | config, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_add` | name, options, servers, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_server_add` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_server_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `upstream_server_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_add` | name, kind, exps, files, enabled, description, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_add_items` | name, items, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_remove_items` | name, items, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_import` | name, content, mode, kind, description, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_preset_apply` | preset, sequence, domestic, overseas, apply, approval | write | yes | 写操作，需用户确认。 |
| `rule_from_geo` | name, kind, category, description, apply, approval | write | yes | 写操作，需用户确认。 |
| `sequence_add` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `sequence_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `sequence_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `step_add` | sequence, exec, name, order, matches, enabled, description, apply, approval | write | yes | 写操作，需用户确认。 |
| `step_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `step_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `step_move` | name, direction, apply, approval | write | yes | 写操作，需用户确认。 |
| `listener_add` | name, protocol, listen, port, entry, cert, key, path, src_ip_header, idle_timeout, enabled, description, apply, approval | write | yes | 写操作，需用户确认。 |
| `listener_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `listener_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `fallback_add` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `fallback_update` | name, options, apply, approval | write | yes | 写操作，需用户确认。 |
| `fallback_delete` | name, apply, approval | write | yes | 写操作，需用户确认。 |
| `hosts_update` | options, apply, approval | write | yes | 写操作，需用户确认。 |
| `geo_update` | kind, url, categories, approval | write | yes | 写操作，需用户确认。 |
| `geo_extract` | kind, category, approval | write | yes | 写操作，需用户确认。 |
| `geo_rollback` | kind, backup, approval | write | yes | 写操作，需用户确认。 |
| `geo_schedule_apply` | enabled, auto_time, auto_days, approval | write | yes | 写操作，需用户确认。 |
| `cache_flush` | approval | write | yes | 写操作，需用户确认。 |
| `log_clear` | type, approval | write | yes | 写操作，需用户确认。 |
| `service_action` | action, approval | write | yes | 写操作，需用户确认。 |
| `service_autostart` | enabled, approval | write | yes | 写操作，需用户确认。 |
| `mcp_set_enabled` | enabled, approval | write | yes | 启用/停用 MCP 集成：部署或移除本插件声明与 hints（不重启 mosdns）。 |
| `core_update` | approval | write | yes | 启动后台核心升级：下载并校验官方核心、备份旧二进制、原子替换 `/usr/bin/mosdns` 并重启，启动失败自动恢复旧版本（不影响配置）。 |
| `core_config_update` | version_url, update_urls, approval | write | yes | 保存核心版本检测 URL 与下载链接模板；不重启 mosdns。 |

## MCP 集成（可选）

### 启用与部署

MCP 集成由 LuCI 配置页的 `MCP 集成（可选）` 子选项控制（`/etc/config/mosdns` 的 `mcp` 段，默认关闭），
与 LuCI 共用同一套 `mosdns` rpcd/ubus 方法。

- **运行依赖**：实际使用 MCP 集成需要目标固件已安装 `mcpd`（提供 `/usr/sbin/mcpd` 与
  `/usr/share/mcp/plugins`）；`mcp-hints-core` 提供公共 hints/ACL，建议一并安装。本包不包含、也不
  重复实现 MCP 服务。
- **配置页显隐**：只有检测到 `mcpd` 实际安装时，LuCI 配置页才显示本段的 `启用 MCP 集成` 开关；未安装
  时整块隐藏且无法通过后端启用。页面每 5 秒刷新一次状态，若在已打开的页面后续单独安装/卸载 MCP 模块，
  开关会随之出现/消失（也可刷新页面确认）。
- **构建子选项**：menuconfig 中 `luci-app-mosdns` 的 `Include MCP integration (mcpd + mcp-hints-core)`
  子选项默认关闭，仅控制是否将这两个运行时包编入固件；不勾选时也可之后通过目标包管理器单独安装 MCP 包，
  再在配置页启用。
- **开启**：在 LuCI → mosdns → 配置中勾选 `启用 MCP 集成` 并保存。后端会：
  1. 在 `/etc/config/mosdns` 的 `mcp` 段写入 `enabled '1'`；
  2. 将 `/usr/share/mosdns/mcp/plugins/mosdns.json` 部署到 `/usr/share/mcp/plugins/mosdns.json`；
  3. 将 `/usr/share/mosdns/mcp/hints/mosdns.json` 部署到 `/usr/share/mcp/hints/core/mosdns.json`
     （仅当 `/usr/share/mcp/hints/core` 存在）；
  4. 通知 mcpd 重新加载工具声明（不重启 mosdns）。
- **关闭**：取消勾选并保存，写入 `enabled '0'` 并移除上述两个活动文件。
- 也可通过后端方法 `mcp_status` 查询状态，或用 `mcp_set_enabled` 切换（MCP 开启后此工具同样可见，
  写操作带确认；未开启时本插件的工具声明不会出现在 `tools/list`）。
- 开关仅部署/移除本插件自己的声明与 hints，不修改 mcpd 配置，也不自动安装 ACL 规则。

### 工具表（67 个；24 只读 + 43 写；由 `tools/gen_mcp.py` 生成）

| MCP 工具 | readonly | ubus 方法 | 确认 | 说明 |
| --- | --- | --- | --- | --- |
| `mosdns.status` | true | `mosdns.status` | — | 读取服务状态、版本、配置摘要、指标与上游健康。 |
| `mosdns.version` | true | `mosdns.version` | — | 读取 mosdns 版本与插件版本。 |
| `mosdns.config_get` | true | `mosdns.config_get` | — | 读取 UCI 配置与摘要（密钥脱敏）。 |
| `mosdns.config_yaml` | true | `mosdns.config_yaml` | — | 预览将生成的 mosdns YAML。 |
| `mosdns.config_validate` | true | `mosdns.config_validate` | — | 校验 UCI 配置。 |
| `mosdns.backups_list` | true | `mosdns.backups_list` | — | 列出配置备份。 |
| `mosdns.upstream_list` | true | `mosdns.upstream_list` | — | 列出上游组与服务器。 |
| `mosdns.upstream_test` | true | `mosdns.upstream_test` | — | 测试上游连通性与延迟（只读，但会访问网络）。 |
| `mosdns.dns_query` | true | `mosdns.dns_query` | — | 单域名 DNS 查询测试（只读，但会访问网络）。 |
| `mosdns.rule_list` | true | `mosdns.rule_list` | — | 列出域名/IP 规则集。 |
| `mosdns.rule_preset_list` | true | `mosdns.rule_preset_list` | — | 列出内置规则模板。 |
| `mosdns.sequence_list` | true | `mosdns.sequence_list` | — | 列出 sequence 与步骤。 |
| `mosdns.sequence_effective` | true | `mosdns.sequence_effective` | — | 预览最终生效流水线。 |
| `mosdns.step_list` | true | `mosdns.step_list` | — | 列出步骤。 |
| `mosdns.listener_list` | true | `mosdns.listener_list` | — | 列出监听器。 |
| `mosdns.fallback_list` | true | `mosdns.fallback_list` | — | 列出 fallback 定义。 |
| `mosdns.geo_status` | true | `mosdns.geo_status` | — | 查看 geo 数据与类别。 |
| `mosdns.cache_stats` | true | `mosdns.cache_stats` | — | 读取缓存与运行指标。 |
| `mosdns.log_read` | true | `mosdns.log_read` | — | 读取并过滤日志。 |
| `mosdns.log_export` | true | `mosdns.log_export` | — | 导出日志文本（1MiB 截断）。 |
| `mosdns.service_status` | true | `mosdns.service_status` | — | 读取服务与配置状态。 |
| `mosdns.mcp_status` | true | `mosdns.mcp_status` | — | 查询 MCP 集成开关、框架目录与部署状态。 |
| `mosdns.core_status` | true | `mosdns.core_status` | — | 读取核心升级任务状态、进度、备份与错误，以及 worker/curl/unzip/架构信息。 |
| `mosdns.core_check` | true | `mosdns.core_check` | — | 检测本地与在线 mosdns 版本（只读但访问网络）。 |
| `mosdns.config_update` | false | `mosdns.config_update` | confirm | 写操作，需用户确认。 |
| `mosdns.config_apply` | false | `mosdns.config_apply` | confirm | 写操作，需用户确认。 |
| `mosdns.config_rollback` | false | `mosdns.config_rollback` | confirm | 写操作，需用户确认。 |
| `mosdns.config_replace` | false | `mosdns.config_replace` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_add` | false | `mosdns.upstream_add` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_update` | false | `mosdns.upstream_update` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_delete` | false | `mosdns.upstream_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_server_add` | false | `mosdns.upstream_server_add` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_server_update` | false | `mosdns.upstream_server_update` | confirm | 写操作，需用户确认。 |
| `mosdns.upstream_server_delete` | false | `mosdns.upstream_server_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_add` | false | `mosdns.rule_add` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_update` | false | `mosdns.rule_update` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_delete` | false | `mosdns.rule_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_add_items` | false | `mosdns.rule_add_items` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_remove_items` | false | `mosdns.rule_remove_items` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_import` | false | `mosdns.rule_import` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_preset_apply` | false | `mosdns.rule_preset_apply` | confirm | 写操作，需用户确认。 |
| `mosdns.rule_from_geo` | false | `mosdns.rule_from_geo` | confirm | 写操作，需用户确认。 |
| `mosdns.sequence_add` | false | `mosdns.sequence_add` | confirm | 写操作，需用户确认。 |
| `mosdns.sequence_update` | false | `mosdns.sequence_update` | confirm | 写操作，需用户确认。 |
| `mosdns.sequence_delete` | false | `mosdns.sequence_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.step_add` | false | `mosdns.step_add` | confirm | 写操作，需用户确认。 |
| `mosdns.step_update` | false | `mosdns.step_update` | confirm | 写操作，需用户确认。 |
| `mosdns.step_delete` | false | `mosdns.step_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.step_move` | false | `mosdns.step_move` | confirm | 写操作，需用户确认。 |
| `mosdns.listener_add` | false | `mosdns.listener_add` | confirm | 写操作，需用户确认。 |
| `mosdns.listener_update` | false | `mosdns.listener_update` | confirm | 写操作，需用户确认。 |
| `mosdns.listener_delete` | false | `mosdns.listener_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.fallback_add` | false | `mosdns.fallback_add` | confirm | 写操作，需用户确认。 |
| `mosdns.fallback_update` | false | `mosdns.fallback_update` | confirm | 写操作，需用户确认。 |
| `mosdns.fallback_delete` | false | `mosdns.fallback_delete` | confirm | 写操作，需用户确认。 |
| `mosdns.hosts_update` | false | `mosdns.hosts_update` | confirm | 写操作，需用户确认。 |
| `mosdns.geo_update` | false | `mosdns.geo_update` | confirm | 写操作，需用户确认。 |
| `mosdns.geo_extract` | false | `mosdns.geo_extract` | confirm | 写操作，需用户确认。 |
| `mosdns.geo_rollback` | false | `mosdns.geo_rollback` | confirm | 写操作，需用户确认。 |
| `mosdns.geo_schedule_apply` | false | `mosdns.geo_schedule_apply` | confirm | 写操作，需用户确认。 |
| `mosdns.cache_flush` | false | `mosdns.cache_flush` | confirm | 写操作，需用户确认。 |
| `mosdns.log_clear` | false | `mosdns.log_clear` | confirm | 写操作，需用户确认。 |
| `mosdns.service_action` | false | `mosdns.service_action` | confirm | 写操作，需用户确认。 |
| `mosdns.service_autostart` | false | `mosdns.service_autostart` | confirm | 写操作，需用户确认。 |
| `mosdns.mcp_set_enabled` | false | `mosdns.mcp_set_enabled` | confirm | 启用/停用 MCP 集成：部署或移除本插件声明与 hints（不重启 mosdns）。 |
| `mosdns.core_update` | false | `mosdns.core_update` | confirm | 启动后台核心升级：替换 `/usr/bin/mosdns` 并重启服务，失败自动回滚（危险操作）。 |
| `mosdns.core_config_update` | false | `mosdns.core_config_update` | confirm | 保存核心版本检测 URL 与下载链接模板（不重启 mosdns）。 |

所有写工具在建议 ACL 中都带 `confirm`，工具描述明确标注影响并声明可选 `approval` 字段（确认后
回传审批号）。`config_update` 等写操作默认 `apply=true` 时会校验、备份、渲染并重启 mosdns；
仅切换 MCP 集成的 `mcp_set_enabled` 与修改核心链接的 `core_config_update` 不重启 mosdns；
`core_update` 会替换 `/usr/bin/mosdns` 并重启服务（启动失败自动回滚）。`config_update` 也支持
`core` 段的 `version_url`/`update_urls` 字段。

### ACL 启用步骤（管理员显式导入）

ACL 建议文件随包放在 staging 目录，**不会被 MCP 开关或 postinst 自动安装**：

```sh
# 1) 检查建议规则（只读和写分组独立）
mcp-acl-import check /usr/share/mosdns/mcp/acl/90-mosdns-read.acl
mcp-acl-import check /usr/share/mosdns/mcp/acl/90-mosdns-write.acl
# 2) 安装只读规则（未安装对应 ACL 时工具调用不会被授权）
mcp-acl-import add /usr/share/mosdns/mcp/acl/90-mosdns-read.acl mosdns-read
# 3) 需要写操作时显式安装写规则（全部带 confirm）
mcp-acl-import add /usr/share/mosdns/mcp/acl/90-mosdns-write.acl mosdns-write
```

写规则全部带 `confirm`：首次调用会返回待批号且不执行；管理员在设备上批准后，使用同一参数
并附加 `"approval": "<approval-id>"` 重试，审批一次性有效：

```sh
mcpd --approvals
mcpd --approve <approval-id>
mcpd --deny <approval-id>
```

MCP 客户端（stdio）配置示例：

```json
{
  "mcpServers": {
    "openwrt": { "command": "/usr/sbin/mcpd", "args": ["-f"] }
  }
}
```

### 边界与测试覆盖

- 工具全名 `mosdns.<tool>`，映射到 ubus 对象 `mosdns` 的同名短方法；MCP ACL 主体为
  `object: "plugin.mosdns"`、`method: "<短方法名>"`。本包只提供工具声明、hints、ACL 建议和 rpcd 后端。
- hints 只提供语义摘要与只读/破坏性等 annotations，不影响权限。
- `MCPD_HOST=/path/to/mcpd-host python3 tests/mcp_e2e_test.py` 针对本仓库的工具声明与 ACL 文件执行
  协议、工具表、ACL 分组、Schema 校验与确认流程测试；结果见下文测试记录。
- 开发环境没有真实 mcpd/ubus 守护进程，真机上的开关部署、ACL 导入、确认审批与 mcpd 工具表重载需按
  本节步骤验证；仓库测试覆盖工具声明与 ACL 分组（24 read + 43 write confirm）同后端 67 个方法的对应关系。

## 测试

需要自行准备的工具：`ucode`（含 `fs`/`uci`/`ubus` 模块）、`mosdns` 5.3.3、`gcc`、`python3`，
以及用于 MCP 协议测试的 mcpd 可执行程序（通过 `MCPD_HOST=/path/to/mcpd-host` 指定，或把
`mcpd-host`/`mcpd` 放入 `PATH`）。

```sh
# 1) MCP 协议/ACL/审批 E2E
MCPD_HOST=/path/to/mcpd-host python3 tests/mcp_e2e_test.py

# 2) 配置页 MCP 开关显隐 / 核心升级 UI 逻辑测试（Node，5 个场景）
node tests/mcp_ui_test.js

# 3) 辅助程序 C 编译（同时验证 geo 解析/查询子命令）
cc -O2 -std=c11 -D_GNU_SOURCE -o /tmp/mosdns-helper src/mosdns-helper.c
# 3) 生成器/后端 host 冒烟使用临时目录替换 /etc 路径、UCI JSON 桩与 mock init；
#    该一次性脚手架未随仓库分发；下列「验证记录」给出其覆盖点与结果。
```

开发验证记录（2026-12-20）：

- `ucode -c` 语法检查：`root/usr/share/mosdns/lib.uc`、`render.uc`、`core-update.uc`、`root/usr/share/rpcd/ucode/mosdns`
  经 host ucode + 模块桩导入检查通过；后端顶层加载 `==> exit 0`。
- 后端 host 冒烟（临时路径 + UCI JSON 桩 + mock init）：`config_get/config_validate/config_yaml/
  backups_list/upstream_list/rule_list/sequence_effective/listener_list/fallback_list/geo_status/
  cache_stats/service_status/log_read/rule_preset_list` 全部返回 `ok=true`（无服务时 `cache_stats`
  返回可读错误）；`config_update` 改 cache 成功、非法选项/非法日志级别被拒绝；规则集/步骤
  新增、`rule_add_items`、`sequence_effective` 通过；DoH 无证书被允许（mosdns 允许明文 HTTP）；
  `config_replace` 删除被引用规则集被校验拦截；日志读取 2 行且密码/token 已脱敏、query 过滤
  1 行、`log_clear query` 只清理 query 行并保留 service 行。
- 后端完整 apply（mock init + 真实 mosdns 5.3.3 amd64）：`config_update(apply=true)` 返回
  `ok=true, applied=true`；`service_status.running=true`、PID 存在、`deployed=true`；
  `service_action(stop)` 成功。生成的 YAML 以 `timeout 3 mosdns start` 验证返回 **124**
  （进程保持运行、`main config loaded`），配置被 5.3.3 接受。
- geo：本地 HTTP 服务提供 `dlc.dat` 时 `geo_update(kind=geosite)` 成功；`geo_status` 显示
  1563 个类别且 `valid=true`；`geo_extract(cn)` 得到 6858 行、`geolocation-!cn` 25194 行；
  不存在的类别返回可读错误。geo 更新使用 http/https URL 白名单（`file://` 被拒绝）。
- 核心升级 host 测试（mock init + 真实 mosdns 5.3.3 amd64）：`core_status` 返回
  `worker=true, curl=true, unzip=true, arch=amd64`；`core_check` 从 GitHub 最新 release 解析到
  `online=v5.3.4`、`local=v5.3.3`、`update_available=true`；`core_config_update` 接受合法模板并
  拒绝 `file://`、非法占位符与超过 8 条 URL；`core_update` 后台下载 `mosdns-linux-amd64.zip`、
  校验版本/ELF 架构、备份旧二进制并原子替换，`core_status` 变为 `done` 且新核心版本为
  `v5.3.4`；模拟新核心无法启动时自动恢复旧 `v5.3.3` 二进制并重启；升级前仅保留 1 份
  `core-before-upgrade.bin`，成功或回滚成功后均删除（旧的多份备份会在下次升级时清理；
  回滚失败时保留该单份备份）；生成 YAML 不包含 `core` 段，
  `config_get.core_defaults` 返回内置默认 `version_url` 与 2 条 `update_urls`。
- MCP：`python3 tests/mcp_e2e_test.py` → **25 checks, 0 failures**（67 个工具全部出现在
  `tools/list`，只读/写 ACL 分组与确认流程通过；见上）。
- MCP 可选开关 host 测试（临时路径 + UCI JSON 桩 + mock init）：初始 `mcp_status` 为
  `enabled=false, framework.available=true, staged=true, deployed=false`；`mcp_set_enabled(true)` 成功
  部署 plugin/hints 且 `ready=true`、内容与 staging 一致；重复启用幂等；`mcp_set_enabled(false)` 删除
  两个活动文件；移除框架插件目录或 `/usr/sbin/mcpd` 后 `framework.available=false`，启用失败、错误
  可读且 UCI 回滚为 `enabled=false`；`config_replace` 改 `mcp.enabled` 同样会同步部署或移除活动文件；
  生成 YAML 不包含 `mcp` 段。同时检查了 rpcd 参数白名单与 ACL JSON 中的
  `mcp_status`/`mcp_set_enabled`。
- 配置页 MCP 显隐与核心升级逻辑（`node tests/mcp_ui_test.js`）：5 个场景通过——`framework.available=false`
  时 MCP 卡片不挂载且 Save 不调用 `mcp_set_enabled`；轮询下安装/卸载 MCP 时开关出现/消失/再出现且
  勾选状态正确；可用时勾选并保存触发 `mcp_set_enabled(true)`；`core_check` 成功显示本地/在线版本并
  在可升级时显示按钮、点击后调用 `core_update`；`core_check` 失败时静默不报错。
- 编译验证：见下文「构建验证」。

## 构建验证

以下为开发期间的一次实际编译记录（ImmortalWrt 源码树、`aarch64_cortex-a53` 目标）；其他架构按相同流程
使用目标交叉编译器即可，本插件未限定目标架构：

```sh
cd <OpenWrt 源码根目录>
GOPROXY=https://goproxy.cn,direct \
  make package/fg/luci-app-mosdns/compile V=s CONFIG_PACKAGE_luci-app-mosdns=y \
  CONFIG_PACKAGE_luci-i18n-mosdns-zh-cn=y
```

- 结果：退出码 0；生成 `bin/packages/aarch64_cortex-a53/base/luci-app-mosdns-1.0.0-r8.apk`
  （93,457 字节，`aarch64_cortex-a53`，apk 格式；2026-12-21 02:50 CST 完成，含官方核心升级、
  核心升级 worker、67 个 rpcd/MCP 方法与 375 条翻译，并包含 `run_argv` 目标机兼容修复，
  `PKG_RELEASE=8`），以及 luci.mk 生成的翻译子包
  `luci-i18n-mosdns-zh-cn-0.apk`（8,664 字节，含 `luci-app-mosdns.zh-cn.lmo`；位于同一 `base` 目录）。英文使用源码 msgid，
  LuCI 不生成 en 语言子包；仓库保留 `po/en/luci-app-mosdns.po` 供校对/参考。
- 2026-12-21 补充 **x86_64 实机验证（OpenWrt 25.12-SNAPSHOT，内核 6.18.55）**：在独立
  x86 源码树用官方静态 `mosdns-linux-amd64.zip`（v5.3.3）打成
  `mosdns-5.3.3-r1.apk`（6,631,927 字节），并编译本插件
  `luci-app-mosdns-1.0.0-r8.apk`（93,136 字节）与翻译包
  `luci-i18n-mosdns-zh-cn-0.apk`（8,662 字节）；通过
  `apk add --allow-untrusted --force-missing-repositories` 安装到 x86_64 测试设备后，
  `ubus call mosdns version`、配置生成/校验、service start/stop/status、规则/上游/序列/geo/
  缓存/日志接口均实测可用。真机 mcpd 0.1.0 验证：`tools/list` 列出全部 67 个 `mosdns.*` 工具；
  未授权 `mosdns.version` 被拒绝（`operation refused by policy`）；用 `mcp-acl-import add`
  安装只读/写入 ACL 库后，只读工具成功，写工具先进入 approval 暂存区，
  `mcpd --approve <id>` 后带 `approval` 重试成功；测试后已移除临时 ACL 库并关闭 MCP 开关
  （活动插件/hints 文件已删除）。测试未改动 `acl/core`。
- 兼容性修复：x86_64 目标机的 ucode 对 `fs.popen(array)` 静默返回空；r8 将 rpcd 后端的
  `run_argv` 改为逐参数 POSIX 单引号转义后以命令字符串调用 `popen`（实现位于
  `root/usr/share/rpcd/ucode/mosdns` 的 `shell_quote`），已用带引号、空格与注入字符的参数验证。
  若从 r7 升级，建议使用 r8 或更新版本。
- 首次构建在依赖 `package/feeds/packages/mosdns` 的 Go 模块下载阶段失败（`proxy.golang.org`
  返回 `EOF`）；设置 `GOPROXY=https://goproxy.cn,direct` 后依赖与主包均编译成功（未修改任何
  既有包 Makefile）。
- 无 C 编译告警；仅有 LuCI 对 CSS3 新属性（`gap`/`grid-template-columns`）的 CSSTidy 提示，
  打包后的 CSS 中这些属性保留。
- 包内文件：默认 UCI、uci-defaults、`/usr/sbin/mosdns-helper`（ELF 64-bit ARM aarch64，
  musl 动态链接，随目标工具链交叉编译）、rpcd ucode 后端、luci.mk 生成的 9 个 JS/CSS、
  菜单/ACL、`lib.uc`/`render.uc`/`core-update.uc`，以及 `/usr/share/mosdns/mcp/` 下的 MCP 插件 JSON、hints
  与 ACL 建议文件；默认**不**包含 `/usr/share/mcp/` 下的活动文件（启用后由后端部署）。
- kconfig 核对：`luci-app-mosdns` 的 `select PACKAGE_mosdns`、`select PACKAGE_rpcd`、
  `select PACKAGE_rpcd-mod-ucode`、`select PACKAGE_ucode`（及 fs/uci/ubus 模块）、
  `select PACKAGE_curl`、`select PACKAGE_unzip`、`select PACKAGE_ca-bundle` 均在列；正式固件中只需选中
  `luci-app-mosdns`，依赖会自动选中，无需到其他菜单手动勾选，再 `make` 即可生成固件。
- menuconfig 子选项核对：构建后 `tmp/.config-package.in` 已生成
  `config PACKAGE_luci-app-mosdns_INCLUDE_MCP` / `depends on PACKAGE_luci-app-mosdns` /
  `bool "Include MCP integration (mcpd + mcp-hints-core)"` / `default n`，并在本包配置下生成
  `select PACKAGE_mcpd if PACKAGE_luci-app-mosdns_INCLUDE_MCP` 与
  `select PACKAGE_mcp-hints-core if PACKAGE_luci-app-mosdns_INCLUDE_MCP`。当前构建树未加入
  `mcpd`/`mcp-hints-core` 两个运行时包，因此扫描时有两条“依赖的包不存在”的警告；本次编译保持
  子选项关闭（默认 n）故不受影响。目标固件加入这两个包后，在 `luci-app-mosdns` 菜单下勾选该子选项
  即可把 MCP 运行时一并编入固件；不勾选也可后续单独安装 MCP 包，再到配置页启用（开关按实际安装显隐）。
- 架构适配：源码/脚本无架构分支，`src/Makefile` 使用目标交叉编译器；本次仅记录了上述
  `aarch64_cortex-a53` 构建，其他架构按相同流程编译即可（未逐一实测）。

## 已知限制

1. 生成的 YAML/运行验证已在 amd64 主机与 x86_64 测试设备完成（mosdns 5.3.3、真实 mcpd）；
   aarch64 已完成交叉编译与 host 验证，但本仓库交付前未在 XG2010G 真机上做 r8 冒烟测试
   （源码/脚本无架构相关逻辑，helper 为 C11）。
2. mosdns 5.3.3 无配置热加载：应用配置会重启进程，造成短暂 DNS 中断；重启失败会自动回滚
   YAML，但 UCI 回滚仅在应用失败路径回退（已写备份）。
3. 缓存负 TTL/预取无对应字段（见上），UI 不提供不存在的开关。
4. 规则页导出仅导出规则集的内联 `exps`，不读取/导出外部规则文件内容；外部文件由 geo 提取或
   手工维护，后端只做路径白名单校验。
5. 上游测速不覆盖 quic/h3；测速为主动探测（UDP/TCP 发送 DNS 查询或 TLS TCP 建连），
   不等同于持续健康检查。
6. 日志查看依赖文件日志；`log_file` 为空时无法读取/导出；日志行过滤为字符串匹配，不解析
   复杂结构；超大日志只取尾部（读取 2 MiB / 导出 1 MiB）。
7. geo dat 需为标准 V2Ray GeoSite/GeoIP 格式（`dlc.dat` 为 GeoSite，`geoip.dat` 为 GeoIP）；
   sing-box rule-set 等其它格式不支持；下载依赖 `curl` 与网络可达性；geo 回滚不自动重提规则集
   文件（已提取的文本文件仍保留，但可能对应旧版本，需重新提取）。
8. 可选 MCP 集成默认关闭，且依赖目标固件提供 mcpd 与 mcp-hints-core；启用/停用只部署或移除本插件
   的声明与 hints，不安装 ACL 规则。x86_64 测试设备（真实 mcpd 0.1.0）已验证 `tools/list`、默认拒绝、
   只读 ACL、写入 ACL 的 confirm + approve 流程与工具重载；ACL 建议需管理员用
   `mcp-acl-import` 显式安装。mcpd 以常驻服务运行时 reload 立即生效；直接以 stdio 启动的
   会话在启动时加载 ACL。`acl/core` 保持不变。
9. DoH 监听器在未提供 cert/key 时按 mosdns 语义为明文 HTTP；需要 HTTPS 请在监听器填写
   cert/key（dot/doq 强制要求）。
10. 核心升级使用 mosdns 官方 Release 的 Linux zip 资产，默认按 CPU 架构映射
    `amd64`/`arm64`/`arm-5`/`arm-6`/`arm-7`/`mips64le-hardfloat`/`mipsle-softfloat`/`ppc64le`；
    官方未发布对应资产的架构会返回可读错误。在线版本检测依赖 `version_url` 重定向或 URL 中包含
    `vX.Y.Z`（GitHub API 不可用时不需要 API）；官方资产命名或下载地址变化时可在 `core` 段自定义
    `version_url`/`update_urls`。核心升级只替换 `/usr/bin/mosdns` 二进制，不改变 `/etc/config/mosdns`；
    升级状态保存在 `/var/run`，重启后丢失；并发升级由锁文件互斥（同一时间只允许一个 worker）。

## 许可证 / License

本项目**自有部分**采用 **MITNC-1.0**（`MIT + NO CLAUDE License`）：MITNC-1.0 在 MIT
式宽松授权的基础上增加了对 Anthropic, PBC 及其关联方、代表和自动化系统（含 Claude 等）的
排除条款，并保留相应的文本与数据挖掘权利。SPDX 标识为 `LicenseRef-MITNC-1.0`，完整文本见
[LICENSE](LICENSE)。

- MITNC-1.0 不是 OSI 认证的开源许可证，GitHub 可能将其识别为 Other；第三方依赖（mosdns、
  LuCI 等）仍遵循各自的许可证，本仓库仅覆盖自有代码。
- 由于 MITNC-1.0 已包含 MIT 式授权并附加排除条款，本仓库不再额外提供可单独选择的纯 MIT
  许可文件，以免被排除方改走 MIT 通道规避排除条款。
- 此说明为非正式表述，不构成法律意见。
