// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// MosDNS UCI -> YAML generator library / MosDNS UCI 到 YAML 生成库
// Pure ucode, no external modules; shared by rpcd backend and offline tests.
// 纯 ucode，无外部模块；供 rpcd 后端与离线测试共用。
// NOTE: this file only *renders and validates*; it never touches the filesystem.

export const VERSION = "1.0.0";
export const DEFAULT_GEOSITE_URL = "https://github.com/v2fly/domain-list-community/releases/latest/download/dlc.dat";
export const DEFAULT_GEOIP_URL = "https://github.com/v2fly/geoip/releases/latest/download/geoip.dat";
export const DEFAULT_CORE_VERSION_URL = "https://github.com/IrineSistiana/mosdns/releases/latest";
export const DEFAULT_CORE_UPDATE_URLS = [
	"https://github.com/IrineSistiana/mosdns/releases/latest/download/mosdns-linux-${arch}.zip",
	"https://github.com/IrineSistiana/mosdns/releases/download/${version}/mosdns-linux-${arch}.zip"
];

const UPSTREAM_SCHEMES = {
	"udp": 1, "tcp": 1, "tls": 1, "https": 1, "quic": 1, "h3": 1,
	"tcp+pipeline": 1, "tls+pipeline": 1
};

const MATCH_TYPES = {
	"qname": 1, "qtype": 1, "qclass": 1, "rcode": 1, "cname": 1,
	"client_ip": 1, "ptr_ip": 1, "has_wanted_ans": 1, "has_resp": 1,
	"env": 1, "random": 1, "string_exp": 1, "resp_ip": 1,
	"_true": 1, "_false": 1
};

const EXEC_TYPES = {
	"mark": 1, "ttl": 1, "sleep": 1, "accept": 1, "reject": 1, "return": 1,
	"goto": 1, "jump": 1, "query_summary": 1, "nftset": 1,
	"metrics_collector": 1, "ipset": 1, "forward_edns0opt": 1, "forward": 1,
	"ecs": 1, "prefer_ipv4": 1, "prefer_ipv6": 1, "drop_resp": 1,
	"debug_print": 1, "cache": 1, "black_hole": 1
};

// Option schema. k = validation kind, d = default (always string / empty list).
// 选项模式：k 为校验类型，d 为默认值。
const SPEC = {
	main: {
		log_level: { k: "enum", v: ["debug", "info", "warn", "error"], d: "info" },
		log_file: { k: "path", dirs: ["/tmp/", "/var/log/", "/etc/mosdns/"], allow_empty: true, d: "/tmp/mosdns.log" },
		log_production: { k: "bool", d: "0" },
		api_listen: { k: "listen", allow_empty: true, d: "127.0.0.1:9091" },
		query_log: { k: "bool", d: "1" }
	},
	cache: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		size: { k: "int", min: 0, max: 1048576, d: "4096" },
		lazy_cache_ttl: { k: "int", min: 0, max: 604800, d: "0" },
		dump_file: { k: "path", dirs: ["/tmp/", "/var/run/", "/etc/mosdns/"], allow_empty: true, d: "" },
		dump_interval: { k: "int", min: 1, max: 86400, d: "600" },
		ttl_mode: { k: "enum", v: ["off", "fix", "range"], d: "off" },
		ttl_fix: { k: "int", min: 0, max: 604800, d: "600" },
		ttl_min: { k: "int", min: 0, max: 604800, d: "300" },
		ttl_max: { k: "int", min: 0, max: 604800, d: "3600" }
	},
	ecs: {
		enabled: { k: "bool", d: "0" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		forward: { k: "bool", d: "0" },
		send: { k: "bool", d: "0" },
		preset: { k: "ip", allow_empty: true, d: "" },
		mask4: { k: "int", min: 0, max: 32, d: "24" },
		mask6: { k: "int", min: 0, max: 128, d: "48" }
	},
	hosts: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		entries: { k: "hostlist", d: [] },
		files: { k: "pathlist", dirs: ["/etc/mosdns/"], d: [] }
	},
	geo: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		geosite_url: { k: "url", d: DEFAULT_GEOSITE_URL },
		geoip_url: { k: "url", d: DEFAULT_GEOIP_URL },
		auto_update: { k: "bool", d: "0" },
		auto_time: { k: "time", d: "04:00" },
		auto_days: { k: "enum", v: ["daily", "weekly"], d: "daily" }
	},
	set: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		kind: { k: "enum", v: ["domain", "ip"], d: "domain" },
		exps: { k: "set_exps", d: [] },
		files: { k: "pathlist", dirs: ["/etc/mosdns/"], d: [] }
	},
	upstream: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		concurrent: { k: "int", min: 0, max: 3, d: "0" },
		socks5: { k: "nospace", max: 256, allow_empty: true, d: "" },
		so_mark: { k: "int", min: 0, max: 2147483647, d: "0" },
		bind_to_device: { k: "ifname", allow_empty: true, d: "" },
		bootstrap: { k: "hostport", allow_empty: true, d: "" },
		bootstrap_version: { k: "enum", v: ["0", "4", "6"], d: "0" }
	},
	upstream_server: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		group: { k: "tag", required: true, d: "" },
		tag: { k: "tag", allow_empty: true, d: "" },
		addr: { k: "upstream_addr", required: true, d: "" },
		dial_addr: { k: "hostport", allow_empty: true, d: "" },
		idle_timeout: { k: "int", min: 0, max: 3600, d: "0" },
		enable_pipeline: { k: "bool", d: "0" },
		enable_http3: { k: "bool", d: "0" },
		insecure_skip_verify: { k: "bool", d: "0" },
		socks5: { k: "nospace", max: 256, allow_empty: true, d: "" },
		so_mark: { k: "int", min: 0, max: 2147483647, d: "0" },
		bind_to_device: { k: "ifname", allow_empty: true, d: "" },
		bootstrap: { k: "hostport", allow_empty: true, d: "" },
		bootstrap_version: { k: "enum", v: ["0", "4", "6"], d: "0" }
	},
	fallback: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		primary: { k: "tag", required: true, d: "" },
		secondary: { k: "tag", required: true, d: "" },
		threshold: { k: "int", min: 1, max: 5000, d: "500" },
		always_standby: { k: "bool", d: "0" }
	},
	sequence: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		auto: { k: "bool", d: "0" }
	},
	step: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		sequence: { k: "tag", required: true, d: "" },
		order: { k: "int", min: 0, max: 100000, d: "10" },
		matches: { k: "matchlist", d: [] },
		exec: { k: "exec", required: true, d: "" }
	},
	listener: {
		enabled: { k: "bool", d: "1" },
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		protocol: { k: "enum", v: ["udp", "tcp", "dot", "doh", "doq"], d: "udp" },
		listen: { k: "ip", required: true, d: "127.0.0.1" },
		port: { k: "int", min: 1, max: 65535, d: "5335" },
		entry: { k: "tag", required: true, d: "main" },
		cert: { k: "path", dirs: ["/etc/", "/usr/share/", "/tmp/"], allow_empty: true, d: "" },
		key: { k: "path", dirs: ["/etc/", "/usr/share/", "/tmp/"], allow_empty: true, d: "" },
		path: { k: "dohpath", allow_empty: true, d: "/dns-query" },
		src_ip_header: { k: "header", allow_empty: true, d: "" },
		idle_timeout: { k: "int", min: 0, max: 3600, d: "0" }
	},
	mcp: {
		enabled: { k: "bool", d: "0" },
		description: { k: "string", max: 256, allow_empty: true, d: "" }
	},
	core: {
		description: { k: "string", max: 256, allow_empty: true, d: "" },
		version_url: { k: "versionurl", d: DEFAULT_CORE_VERSION_URL },
		update_urls: { k: "urltemplatelist", d: [] }
	}
};

const SINGLETONS = { main: 1, cache: 1, ecs: 1, hosts: 1, geo: 1, mcp: 1, core: 1 };
const NATIVE_TYPES = { main: 1, cache: 1, ecs: 1, hosts: 1, geo: 1, mcp: 1, core: 1, set: 1, upstream: 1, upstream_server: 1, fallback: 1, sequence: 1, step: 1, listener: 1 };

// ---------- basic helpers ----------

function str_of(v) { return v == null ? "" : ("" + v); }

export function to_bool(v) {
	if (v == true || v == 1) return true;
	if (v == false || v == 0) return false;
	let s = str_of(v);
	return (s == "1" || s == "true" || s == "on" || s == "yes");
}

export function list_of(v) {
	if (v == null) return [];
	if (type(v) == "array") return v;
	if (type(v) == "string") { if (v == "") return []; return [v]; }
	return [v];
}

function is_enabled(sec) {
	if (sec == null) return false;
	let v = sec.enabled;
	if (v == null) return true;
	return to_bool(v);
}

function int_val(s) {
	let n = int(str_of(s));
	return (n == null) ? 0 : n;
}

function has_ws(s) { return match(s, /\s/) != null; }

function trim_ws(s) { return trim(str_of(s)); }

// ---------- IP / host / port ----------

export function is_ipv4(s) {
	if (type(s) != "string" || s == "") return false;
	let p = split(s, ".");
	if (length(p) != 4) return false;
	for (let i = 0; i < 4; i++) {
		if (!match(p[i], /^[0-9]{1,3}$/)) return false;
		if (length(p[i]) > 1 && substr(p[i], 0, 1) == "0") return false;
		let n = int(p[i]);
		if (n == null || n < 0 || n > 255) return false;
	}
	return true;
}

function ipv6_group_count(side, allow_v4) {
	if (side == "") return 0;
	let ps = split(side, ":");
	let n = 0;
	for (let i = 0; i < length(ps); i++) {
		let part = ps[i];
		if (part == "") return -1;
		if (index(part, ".") >= 0) {
			if (!(allow_v4 && i == length(ps) - 1 && is_ipv4(part))) return -1;
			n += 2;
		} else {
			if (!match(part, /^[0-9a-fA-F]{1,4}$/)) return -1;
			n += 1;
		}
	}
	return n;
}

export function is_ipv6(s) {
	if (type(s) != "string" || index(s, ":") < 0) return false;
	if (match(s, /[^0-9a-fA-F:.]/)) return false;
	let dbl = index(s, "::");
	if (dbl >= 0) {
		if (index(substr(s, dbl + 2), "::") >= 0) return false;
		let ln = ipv6_group_count(substr(s, 0, dbl), false);
		let rn = ipv6_group_count(substr(s, dbl + 2), true);
		if (ln < 0 || rn < 0) return false;
		return (ln + rn) < 8;
	}
	return ipv6_group_count(s, true) == 8;
}

export function valid_ip(s) { return is_ipv4(s) || is_ipv6(s); }

function valid_hostname(h) {
	if (h == "") return false;
	if (length(h) > 253) return false;
	if (!match(h, /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/)) return false;
	let labels = split(h, ".");
	for (let i = 0; i < length(labels); i++) {
		if (labels[i] == "" || length(labels[i]) > 63) return false;
	}
	return true;
}

// Parses host[:port] with IPv6 bracket support. Returns {host, port} or null.
function parse_hostport(s, require_port) {
	if (type(s) != "string" || s == "") return null;
	let host = "";
	let port = "";
	if (substr(s, 0, 1) == "[") {
		let end = index(s, "]");
		if (end < 0) return null;
		host = substr(s, 1, end - 1);
		let rest = substr(s, end + 1);
		if (rest == "") {
			if (require_port) return null;
		} else if (substr(rest, 0, 1) == ":" && length(rest) > 1) {
			port = substr(rest, 1);
		} else return null;
		if (!is_ipv6(host)) return null;
	} else {
		let colon = index(s, ":");
		if (colon < 0) {
			host = s;
			if (require_port) return null;
		} else {
			if (index(substr(s, colon + 1), ":") >= 0) return null;
			host = substr(s, 0, colon);
			port = substr(s, colon + 1);
		}
	}
	if (port != "") {
		if (!match(port, /^[0-9]{1,5}$/)) return null;
		let p = int(port);
		if (p == null || p < 1 || p > 65535) return null;
	} else if (require_port) return null;
	if (host == "") return null;
	if (!is_ipv4(host) && !is_ipv6(host) && !valid_hostname(host)) return null;
	return { host: host, port: port };
}

export function join_hostport(host, port) {
	if (index(host, ":") >= 0) return "[" + host + "]:" + str_of(port);
	return host + ":" + str_of(port);
}

export function parse_cidr(s) {
	if (type(s) != "string") return null;
	let slash = index(s, "/");
	let ip = s;
	let prefix = null;
	if (slash >= 0) {
		ip = substr(s, 0, slash);
		let ps = substr(s, slash + 1);
		if (!match(ps, /^[0-9]{1,3}$/)) return null;
		prefix = int(ps);
	}
	if (is_ipv4(ip)) {
		if (prefix != null && (prefix < 0 || prefix > 32)) return null;
		return { host: ip, prefix: prefix };
	}
	if (is_ipv6(ip)) {
		if (prefix != null && (prefix < 0 || prefix > 128)) return null;
		return { host: ip, prefix: prefix };
	}
	return null;
}

// ---------- paths / urls / addresses ----------

function path_under(p, dirs) {
	if (type(p) != "string" || p == "") return false;
	if (length(p) > 512) return false;
	if (substr(p, 0, 1) != "/") return false;
	if (match(p, /[^A-Za-z0-9._\/-]/)) return false;
	let segs = split(p, "/");
	for (let i = 0; i < length(segs); i++) {
		if (segs[i] == "..") return false;
		if (segs[i] == "" && i != 0) return false;
	}
	for (let i = 0; i < length(dirs); i++) {
		let d = dirs[i];
		if (substr(p, 0, length(d)) == d && length(p) > length(d)) return true;
	}
	return false;
}

function valid_url(u) {
	if (type(u) != "string" || length(u) > 1024) return false;
	let rest;
	if (substr(u, 0, 8) == "https://") rest = substr(u, 8);
	else if (substr(u, 0, 7) == "http://") rest = substr(u, 7);
	else return false;
	if (has_ws(rest)) return false;
	if (match(rest, /['"<>\\]/)) return false;
	let slash = index(rest, "/");
	let hp = rest, path = "";
	if (slash >= 0) { hp = substr(rest, 0, slash); path = substr(rest, slash); }
	if (parse_hostport(hp, false) == null) return false;
	if (path != "" && match(path, /[^A-Za-z0-9._~\/?&=%+\-:]/)) return false;
	return true;
}

// Core update URLs may contain ${arch}, ${Arch}, ${version} and ${latest_ver}.
// 核心升级 URL 允许 ${arch}/${Arch}/${version}/${latest_ver} 占位符。
function expand_core_url(u, arch, version) {
	let s = str_of(u);
	s = replace(s, /\$\{arch\}/g, str_of(arch));
	s = replace(s, /\$\{Arch\}/g, str_of(arch));
	s = replace(s, /\$\{version\}/g, str_of(version));
	s = replace(s, /\$\{latest_ver\}/g, str_of(version));
	return s;
}

export function valid_core_url_template(u) {
	if (type(u) != "string" || length(u) == 0 || length(u) > 1024) return false;
	let s = expand_core_url(u, "amd64", "v5.3.4");
	// Any leftover brace or dollar means an unsupported placeholder.
	if (index(s, "$") >= 0 || index(s, "{") >= 0 || index(s, "}") >= 0) return false;
	return valid_url(s);
}

export function valid_core_version_url(u) {
	if (!valid_core_url_template(u)) return false;
	if (match(str_of(u), /\$\{(version|latest_ver)\}/)) return false;
	return true;
}

export function core_url_expand(u, arch, version) {
	return expand_core_url(u, arch, version);
}

export function default_core_options() {
	let urls = [];
	for (let i = 0; i < length(DEFAULT_CORE_UPDATE_URLS); i++) push(urls, DEFAULT_CORE_UPDATE_URLS[i]);
	return { description: "", version_url: DEFAULT_CORE_VERSION_URL, update_urls: urls };
}

// Parse a mosdns release/version string into a normalized vX.Y.Z tag.
export function normalize_core_version(s) {
	let m = match(str_of(s), /v?([0-9]+)\.([0-9]+)\.([0-9]+)/);
	if (m == null) return null;
	let a = int(m[1]), b = int(m[2]), c = int(m[3]);
	if (a == null || b == null || c == null) return null;
	return sprintf("v%d.%d.%d", a, b, c);
}

export function compare_core_versions(a, b) {
	let na = normalize_core_version(a);
	let nb = normalize_core_version(b);
	if (na == null || nb == null) return null;
	let pa = split(substr(na, 1), ".");
	let pb = split(substr(nb, 1), ".");
	for (let i = 0; i < 3; i++) {
		let x = int(pa[i]), y = int(pb[i]);
		if (x < y) return -1;
		if (x > y) return 1;
	}
	return 0;
}

// Map `uname -m` to mosdns release asset architecture names.
export function core_asset_arch(machine) {
	let m = str_of(machine);
	let map = {
		"x86_64": "amd64", "amd64": "amd64",
		"aarch64": "arm64", "arm64": "arm64",
		"armv7l": "arm-7", "armv7": "arm-7",
		"armv6l": "arm-6", "armv6": "arm-6",
		"armv5l": "arm-5", "armv5": "arm-5",
		"mips64el": "mips64le-hardfloat", "mips64le": "mips64le-hardfloat",
		"mipsel": "mipsle-softfloat", "mipsle": "mipsle-softfloat",
		"ppc64le": "ppc64le"
	};
	return map[m] == null ? null : map[m];
}

// Expected ELF e_ident class/data and e_machine (little-endian assets only).
export function core_elf_expected(arch) {
	let map = {
		"amd64": { cls: 2, data: 1, machine: 62 },
		"arm64": { cls: 2, data: 1, machine: 183 },
		"arm-5": { cls: 1, data: 1, machine: 40 },
		"arm-6": { cls: 1, data: 1, machine: 40 },
		"arm-7": { cls: 1, data: 1, machine: 40 },
		"mips64le-hardfloat": { cls: 2, data: 1, machine: 8 },
		"mipsle-softfloat": { cls: 1, data: 1, machine: 8 },
		"ppc64le": { cls: 2, data: 1, machine: 21 }
	};
	return map[str_of(arch)] == null ? null : map[str_of(arch)];
}

export function valid_upstream_addr(addr) {
	if (type(addr) != "string" || addr == "" || length(addr) > 512) return false;
	if (has_ws(addr)) return false;
	if (match(addr, /['"<>\\]/)) return false;
	let scheme = null;
	let rest = addr;
	let p = index(addr, "://");
	if (p >= 0) {
		scheme = substr(addr, 0, p);
		rest = substr(addr, p + 3);
		if (!UPSTREAM_SCHEMES[scheme] || rest == "") return false;
	}
	let slash = index(rest, "/");
	let hp = rest, path = "";
	if (slash >= 0) { hp = substr(rest, 0, slash); path = substr(rest, slash); }
	let h = parse_hostport(hp, false);
	if (h == null) return false;
	if (scheme == null || scheme == "udp") {
		if (!valid_ip(h.host)) return false;
	}
	if (path != "") {
		if (scheme != "https" && scheme != "h3") return false;
		if (substr(path, 0, 1) != "/") return false;
		if (match(path, /[^A-Za-z0-9._~\/?&=%+\-:]/)) return false;
	}
	return true;
}

function valid_doh_path(p) {
	if (type(p) != "string" || p == "") return false;
	if (substr(p, 0, 1) != "/") return false;
	if (length(p) > 256) return false;
	if (match(p, /[^A-Za-z0-9._~\/-]/)) return false;
	return true;
}

function valid_header(h) {
	return match(h, /^[A-Za-z0-9-]{1,64}$/) != null;
}

// ---------- domain / rule syntax ----------

function valid_domain_pattern(pat, allow_prefix) {
	if (type(pat) != "string" || pat == "" || length(pat) > 1024) return false;
	if (match(pat, /[\r\n]/)) return false;
	if (allow_prefix) {
		let prefixes = ["full:", "domain:", "keyword:", "regexp:"];
		for (let i = 0; i < length(prefixes); i++) {
			let pre = prefixes[i];
			if (substr(pat, 0, length(pre)) == pre) {
				let v = substr(pat, length(pre));
				if (v == "") return false;
				if (pre == "regexp:") {
					if (length(v) > 512) return false;
					return true;
				}
				if (has_ws(v)) return false;
				return true;
			}
		}
	}
	if (has_ws(pat)) return false;
	return true;
}

function validate_domain_rule(line) {
	let t = trim(str_of(line));
	if (t == "") return "empty rule";
	if (substr(t, 0, 1) == "#") return null;
	if (!valid_domain_pattern(t, true)) return "invalid domain rule (prefix full:/domain:/keyword:/regexp: or plain domain, no spaces)";
	return null;
}

function validate_ip_rule(line) {
	let t = trim(str_of(line));
	if (t == "") return "empty rule";
	if (substr(t, 0, 1) == "#") return null;
	if (has_ws(t)) return "CIDR/IP rule must not contain spaces";
	if (parse_cidr(t) == null) return "invalid CIDR or IP";
	return null;
}

function validate_hosts_entry(line) {
	let t = trim(str_of(line));
	if (t == "") return "empty host entry";
	if (substr(t, 0, 1) == "#") return null;
	let fields = match(t, /\S+/g);
	if (fields == null || length(fields) < 2) return "host entry needs '<domain> <ip> [ip...]'";
	if (!valid_domain_pattern(fields[0][0], true)) return "invalid host domain pattern";
	for (let i = 1; i < length(fields); i++) {
		if (!valid_ip(fields[i][0])) return "invalid IP address '" + fields[i][0] + "'";
	}
	return null;
}

function try_match(s) {
	let a = match(s, /\[([0-9a-fA-F:.]*)\]/);
	return a;
}

function valid_tag(t) {
	return match(t, /^[A-Za-z][A-Za-z0-9_]{0,63}$/) != null;
}

// Splits "type args" (or "$tag") into parts. Returns null on empty.
function split_expr(expr) {
	let t = trim(str_of(expr));
	if (t == "") return null;
	let m = match(t, /^(\S+)\s+(.+)$/);
	if (m != null) return { type: m[1], args: trim(m[2]) };
	return { type: t, args: "" };
}

function check_set_ref(expr_type, arg, sets, scope, errors) {
	if (arg == "") return;
	// arg may be "$tag" or a list of tokens containing "$tag" expressions
	let toks = match(arg, /\S+/g);
	if (toks == null) return;
	for (let i = 0; i < length(toks); i++) {
		let t = toks[i][0];
		if (substr(t, 0, 1) != "$") continue;
		let tag = substr(t, 1);
		if (sets[tag] == null) {
			push(errors, scope + ": references unknown or disabled set $" + tag);
			continue;
		}
		if ((expr_type == "qname" || expr_type == "cname") && sets[tag].kind != "domain")
			push(errors, scope + ": " + expr_type + " requires a domain set, $" + tag + " is ip");
		if ((expr_type == "client_ip" || expr_type == "resp_ip" || expr_type == "ptr_ip") && sets[tag].kind != "ip")
			push(errors, scope + ": " + expr_type + " requires an ip set, $" + tag + " is domain");
	}
}

function validate_match_expr(expr) {
	let neg = false;
	let t = trim(str_of(expr));
	if (t == "") return "empty match expression";
	if (substr(t, 0, 1) == "!") { neg = true; t = trim(substr(t, 1)); if (t == "") return "empty match after '!'"; }
	let p = split_expr(t);
	if (p == null) return "invalid match expression";
	if (substr(p.type, 0, 1) == "$") {
		if (!valid_tag(substr(p.type, 1))) return "invalid plugin tag reference '" + p.type + "'";
		return null;
	}
	if (!MATCH_TYPES[p.type]) return "unknown matcher type '" + p.type + "'";
	let need_arg = { qname: 1, qtype: 1, qclass: 1, rcode: 1, cname: 1, client_ip: 1, ptr_ip: 1, env: 1, string_exp: 1, resp_ip: 1 };
	if (need_arg[p.type] && p.args == "") return "matcher '" + p.type + "' requires an argument";
	return null;
}

function validate_exec_expr(expr) {
	let t = trim(str_of(expr));
	if (t == "") return "empty exec expression";
	if (substr(t, 0, 1) == "!") return "exec expression cannot be negated";
	let p = split_expr(t);
	if (p == null) return "invalid exec expression";
	if (substr(p.type, 0, 1) == "$") {
		if (!valid_tag(substr(p.type, 1))) return "invalid plugin tag reference '" + p.type + "'";
		return null;
	}
	if (!EXEC_TYPES[p.type]) return "unknown executable type '" + p.type + "'";
	if ((p.type == "goto" || p.type == "jump") && p.args == "") return "'" + p.type + "' requires a target sequence tag";
	if (p.type == "goto" || p.type == "jump") {
		if (has_ws(p.args)) return "'" + p.type + "' takes exactly one target tag";
	}
	if (p.type == "ttl") {
		if (p.args == "") return "'ttl' requires '<fix>' or '<min>-<max>'";
		if (!match(p.args, /^[0-9]+(-[0-9]+)?$/)) return "invalid ttl argument";
		if (index(p.args, "-") >= 0) {
			let a = split(p.args, "-");
			let lo = int(a[0]), hi = int(a[1]);
			if (lo == null || hi == null || lo > hi) return "ttl range must be 'min-max' with min <= max";
			if (lo < 0 || hi > 604800) return "ttl out of range";
		}
	}
	if (p.type == "reject" && p.args != "") {
		if (!match(p.args, /^[0-9]{1,4}$/) || int(p.args) > 4095) return "invalid reject rcode (0-4095)";
	}
	if (p.type == "forward") {
		if (p.args == "") return "'forward' requires at least one upstream address";
		let toks = match(p.args, /\S+/g);
		for (let i = 0; i < length(toks); i++) {
			if (!valid_upstream_addr(toks[i][0])) return "invalid upstream address in forward: '" + toks[i][0] + "'";
		}
	}
	if (p.type == "metrics_collector" && p.args == "") return "'metrics_collector' requires a name";
	return null;
}

// ---------- option validation ----------

function validate_list_items(cfg, sec, opt, spec, val) {
	if (type(val) != "array") return "must be a list";
	let kind = spec.k;
	for (let i = 0; i < length(val); i++) {
		let item = val[i];
		if (type(item) != "string") return "item #" + i + " must be a string";
		if (kind == "pathlist") {
			if (!path_under(item, spec.dirs)) return "item '" + item + "' must be a safe path under " + join("/", spec.dirs);
		} else if (kind == "set_exps") {
			let setkind = str_of(sec.kind == null ? "domain" : sec.kind);
			let e = (setkind == "ip") ? validate_ip_rule(item) : validate_domain_rule(item);
			if (e != null) return "item #" + i + ": " + e;
		} else if (kind == "hostlist") {
			let e = validate_hosts_entry(item);
			if (e != null) return "item #" + i + ": " + e;
		} else if (kind == "matchlist") {
			let e = validate_match_expr(item);
			if (e != null) return "item #" + i + ": " + e;
		} else if (kind == "urltemplatelist") {
			if (length(val) > 8) return "too many items (max 8)";
			if (!valid_core_url_template(item)) return "item '" + item + "' must be a valid http(s) URL template (placeholders: ${arch}, ${Arch}, ${version}, ${latest_ver})";
		} else return "unsupported list kind";
	}
	return null;
}

function validate_value(cfg, sec, opt, spec, val) {
	let k = spec.k;
	if (k == "bool") {
		if (val === true || val === false) return null;
		if (str_of(val) == "0" || str_of(val) == "1") return null;
		return "must be '0' or '1'";
	}
	if (k == "int") {
		let n = null;
		if (type(val) == "int") n = val;
		else if (type(val) == "string" && match(val, /^-?[0-9]+$/)) n = int(val);
		if (n == null) return "must be an integer";
		if (spec.min != null && n < spec.min) return "must be >= " + spec.min;
		if (spec.max != null && n > spec.max) return "must be <= " + spec.max;
		return null;
	}
	if (k == "enum") {
		let s = str_of(val);
		for (let i = 0; i < length(spec.v); i++) if (spec.v[i] == s) return null;
		return "must be one of: " + join(", ", spec.v);
	}
	if (k == "tag") {
		let s = str_of(val);
		if (s == "") return spec.required ? "is required" : null;
		if (!valid_tag(s)) return "invalid tag (use letters, digits, underscore; must start with a letter; max 64 chars)";
		return null;
	}
	if (k == "string") {
		let s = str_of(val);
		if (s == "" && !spec.allow_empty) return "is required";
		if (spec.max != null && length(s) > spec.max) return "too long (max " + spec.max + ")";
		if (match(s, /[\r\n]/)) return "must be a single line";
		return null;
	}
	if (k == "nospace") {
		let s = str_of(val);
		if (s == "" && !spec.allow_empty) return "is required";
		if (spec.max != null && length(s) > spec.max) return "too long";
		if (has_ws(s) || match(s, /[\r\n]/)) return "must not contain whitespace";
		return null;
	}
	if (k == "ifname") {
		let s = str_of(val);
		if (s == "" && !spec.allow_empty) return "is required";
		if (length(s) > 32 || match(s, /[^A-Za-z0-9_.:@-]/)) return "invalid interface name";
		return null;
	}
	if (k == "path") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (!path_under(s, spec.dirs)) return "path must be under " + join(", ", spec.dirs);
		return null;
	}
	if (k == "ip") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (!valid_ip(s)) return "must be an IPv4/IPv6 address";
		return null;
	}
	if (k == "listen") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (parse_hostport(s, true) == null) return "must be host:port (use [IPv6]:port)";
		return null;
	}
	if (k == "hostport") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (parse_hostport(s, false) == null) return "must be host[:port] (use [IPv6]:port)";
		return null;
	}
	if (k == "upstream_addr") {
		let s = str_of(val);
		if (s == "") return "is required";
		if (!valid_upstream_addr(s)) return "invalid upstream address (scheme://host[:port][/path]; udp/tcp bare host must be an IP)";
		return null;
	}
	if (k == "url") {
		let s = str_of(val);
		if (s == "") return "is required";
		if (!valid_url(s)) return "must be a valid http(s) URL";
		return null;
	}
	if (k == "urltemplate") {
		let s = str_of(val);
		if (s == "") return "is required";
		if (!valid_core_url_template(s)) return "must be a valid http(s) URL template (placeholders: ${arch}, ${Arch}, ${version}, ${latest_ver})";
		return null;
	}
	if (k == "versionurl") {
		let s = str_of(val);
		if (s == "") return "is required";
		if (!valid_core_version_url(s)) return "must be a valid http(s) URL template (allowed placeholder: ${arch})";
		return null;
	}
	if (k == "time") {
		let s = str_of(val);
		if (!match(s, /^([01][0-9]|2[0-3]):[0-5][0-9]$/)) return "must be HH:MM (24h)";
		return null;
	}
	if (k == "header") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (!valid_header(s)) return "invalid HTTP header name";
		return null;
	}
	if (k == "dohpath") {
		let s = str_of(val);
		if (s == "") return spec.allow_empty ? null : "is required";
		if (!valid_doh_path(s)) return "must start with '/' and contain only URL-safe characters";
		return null;
	}
	if (k == "exec") {
		let s = str_of(val);
		if (s == "") return "is required";
		return validate_exec_expr(s);
	}
	if (k == "pathlist" || k == "hostlist" || k == "matchlist" || k == "set_exps" || k == "urltemplatelist") {
		return validate_list_items(cfg, sec, opt, spec, val);
	}
	return "unsupported option kind '" + k + "'";
}

// Returns an error string (already prefixed with section.option) or null.
export function validate_option(cfg, sec_name, opt, val) {
	if (cfg == null || type(cfg) != "object") return "invalid config";
	let sec = cfg[sec_name];
	if (sec == null || type(sec) != "object") return "section '" + sec_name + "' not found";
	let stype = sec[".type"];
	let specs = SPEC[stype];
	if (specs == null) return "unknown section type '" + str_of(stype) + "'";
	let spec = specs[opt];
	if (spec == null) return sec_name + "." + opt + ": unknown option";
	let e = validate_value(cfg, sec, opt, spec, val);
	if (e != null) return sec_name + "." + opt + ": " + e;
	return null;
}

export function option_spec(type_, opt) { return SPEC[type_] == null ? null : (SPEC[type_][opt] == null ? null : SPEC[type_][opt]); }

export function default_options(type_) {
	let specs = SPEC[type_];
	let o = {};
	if (specs == null) return o;
	for (let k in specs) {
		let d = specs[k].d;
		if (type(d) == "array") o[k] = [];
		else o[k] = d == null ? "" : d;
	}
	return o;
}

export function section_types() {
	let out = [];
	for (let k in SPEC) push(out, k);
	return out;
}

function get_opt(sec, type_, name) {
	let v = sec[name];
	if (v == null) {
		let sp = SPEC[type_][name];
		v = (sp == null) ? "" : sp.d;
	}
	if (v == null) return "";
	if (type(v) == "array") return v;
	return v;
}

// ---------- YAML rendering ----------

function yaml_scalar(v) {
	let t = type(v);
	if (t == "bool") return v ? "true" : "false";
	if (t == "int") return sprintf("%d", v);
	if (t == "double") return sprintf("%g", v);
	if (v == null) return "''";
	let s = "" + v;
	return "'" + replace(s, "'", "''") + "'";
}

function spaces(n) {
	let s = "";
	for (let i = 0; i < n; i++) s += " ";
	return s;
}

// Recursive YAML renderer for maps and sequences (single function to avoid
// mutual forward references, which ucode does not support at module top level).
function yaml_node_lines(v, indent, seq) {
	let lines = [];
	let pad = spaces(indent);
	if (seq) {
		let arr = v;
		for (let i = 0; i < length(arr); i++) {
			let item = arr[i];
			let t = type(item);
			if (t == "object") {
				let sub = yaml_node_lines(item, indent + 2, false);
				if (length(sub) == 0) push(lines, pad + "- {}");
				else {
					sub[0] = pad + "- " + substr(sub[0], indent + 2);
					for (let j = 0; j < length(sub); j++) push(lines, sub[j]);
				}
			} else if (t == "array") {
				let sub = yaml_node_lines(item, indent + 2, true);
				if (length(sub) == 0) push(lines, pad + "- []");
				else {
					sub[0] = pad + "- " + substr(sub[0], indent + 2);
					for (let j = 0; j < length(sub); j++) push(lines, sub[j]);
				}
			} else {
				push(lines, pad + "- " + yaml_scalar(item));
			}
		}
		return lines;
	}
	let obj = v;
	for (let k in obj) {
		let val = obj[k];
		let t = type(val);
		if (t == "object") {
			push(lines, pad + k + ":");
			let sub = yaml_node_lines(val, indent + 2, false);
			for (let i = 0; i < length(sub); i++) push(lines, sub[i]);
		} else if (t == "array") {
			if (length(val) == 0) push(lines, pad + k + ": []");
			else {
				push(lines, pad + k + ":");
				let sub = yaml_node_lines(val, indent + 2, true);
				for (let i = 0; i < length(sub); i++) push(lines, sub[i]);
			}
		} else {
			push(lines, pad + k + ": " + yaml_scalar(val));
		}
	}
	return lines;
}

// ---------- build / validation ----------

function add_sorted(map, type_, entry) {
	if (map[type_] == null) map[type_] = [];
	let arr = map[type_];
	push(arr, entry);
}

function find_section(arr, name) {
	for (let i = 0; i < length(arr); i++) if (arr[i].name == name) return arr[i];
	return null;
}

function section_entry(arr, name) {
	return find_section(arr, name);
}

function sort_sections(arr) {
	// insertion sort by (.index, .name) for deterministic output
	for (let i = 1; i < length(arr); i++) {
		let x = arr[i];
		let j = i - 1;
		while (j >= 0 && (arr[j].index > x.index || (arr[j].index == x.index && arr[j].name > x.name))) {
			arr[j + 1] = arr[j];
			j--;
		}
		arr[j + 1] = x;
	}
	return arr;
}

function collect_sections(cfg, errors) {
	let bytype = {};
	for (let k in cfg) {
		let sec = cfg[k];
		if (type(sec) != "object") { push(errors, "section '" + k + "': invalid section object"); continue; }
		let stype = sec[".type"];
		if (stype == null || stype == "") { push(errors, "section '" + k + "': missing type"); continue; }
		if (stype == ".meta") continue;
		if (sec[".anonymous"] === true) { push(errors, "section '" + k + "' (" + stype + "): anonymous sections are not allowed"); continue; }
		if (NATIVE_TYPES[stype] == null) { push(errors, "section '" + k + "': unknown section type '" + stype + "'"); continue; }
		if (bytype[stype] == null) bytype[stype] = [];
		let idx = sec[".index"];
		if (type(idx) != "int") idx = 0;
		push(bytype[stype], { name: k, type: stype, index: idx, sec: sec });
	}
	for (let t in bytype) sort_sections(bytype[t]);
	return bytype;
}

function opt(sec, type_, name) {
	if (sec == null) {
		let sp = SPEC[type_][name];
		let d = sp == null ? "" : sp.d;
		return type(d) == "array" ? [] : (d == null ? "" : d);
	}
	return get_opt(sec, type_, name);
}

function sec_or_null(bytype, type_) {
	let arr = bytype[type_];
	if (arr == null || length(arr) == 0) return null;
	return arr[0].sec;
}

function clean_lines(list) {
	let out = [];
	let arr = list_of(list);
	for (let i = 0; i < length(arr); i++) {
		let t = trim(str_of(arr[i]));
		if (t == "" || substr(t, 0, 1) == "#") continue;
		push(out, t);
	}
	return out;
}

function report_option_errors(cfg, bytype, errors) {
	for (let t in bytype) {
		for (let i = 0; i < length(bytype[t]); i++) {
			let ent = bytype[t][i];
			let sec = ent.sec;
			for (let o in sec) {
				if (substr(o, 0, 1) == ".") continue;
				let sp = SPEC[t][o];
				if (sp == null) { push(errors, ent.name + "." + o + ": unknown option"); continue; }
				let e = validate_value(cfg, sec, o, sp, sec[o]);
				if (e != null) push(errors, ent.name + "." + o + ": " + e);
			}
		}
	}
}

function check_refs(seq_tag, match_expr, sets, errors, scope) {
	let t = trim(str_of(match_expr));
	if (substr(t, 0, 1) == "!") t = trim(substr(t, 1));
	let p = split_expr(t);
	if (p == null) return;
	if (substr(p.type, 0, 1) == "$") {
		let tag = substr(p.type, 1);
		if (sets[tag] == null) push(errors, scope + ": references unknown or disabled matcher plugin $" + tag);
		return;
	}
	check_set_ref(p.type, p.args, sets, scope, errors);
}

// Returns { plugin: bool, seq/fb deps } from an exec expression, recording errors.
function check_exec_refs(exec, seq_map, fb_map, up_map, set_map, errors, scope) {
	let p = split_expr(exec);
	if (p == null) return null;
	if (substr(p.type, 0, 1) == "$") {
		let tag = substr(p.type, 1);
		if (seq_map[tag] != null || fb_map[tag] != null) return tag;
		if (up_map[tag] != null) return null;
		if (tag == "__cache" || tag == "__ecs" || tag == "__hosts") return null;
		push(errors, scope + ": references unknown or disabled plugin $" + tag);
		return null;
	}
	if (p.type == "goto" || p.type == "jump") {
		let tag = p.args;
		if (seq_map[tag] == null) { push(errors, scope + ": " + p.type + " target '" + tag + "' is not an enabled sequence"); return null; }
		return tag;
	}
	return null;
}

export function build(cfg, opts) {
	if (opts == null) opts = {};
	let errors = [];
	let warnings = [];
	let bytype = collect_sections(cfg, errors);
	for (let t in SINGLETONS) {
		if (bytype[t] != null && length(bytype[t]) > 1) {
			let names = [];
			for (let i = 0; i < length(bytype[t]); i++) push(names, bytype[t][i].name);
			push(errors, "multiple '" + t + "' sections found (" + join(", ", names) + "); only one is allowed");
		}
	}
	report_option_errors(cfg, bytype, errors);

	let mainSec = sec_or_null(bytype, "main");
	let cacheSec = sec_or_null(bytype, "cache");
	let ecsSec = sec_or_null(bytype, "ecs");
	let hostsSec = sec_or_null(bytype, "hosts");
	let ttlMode = "off", ttlFix = 600, ttlMin = 300, ttlMax = 3600;
	if (cacheSec != null) {
		ttlMode = str_of(opt(cacheSec, "cache", "ttl_mode"));
		ttlFix = int_val(opt(cacheSec, "cache", "ttl_fix"));
		ttlMin = int_val(opt(cacheSec, "cache", "ttl_min"));
		ttlMax = int_val(opt(cacheSec, "cache", "ttl_max"));
		if (ttlMode == "range" && ttlMin > ttlMax) push(errors, "cache.ttl_min: must be <= ttl_max");
	}

	// Maps for enabled plugins
	let sets = {}, seqs = {}, fbs = {}, ups = {}, serversByGroup = {};
	if (bytype.set != null) for (let i = 0; i < length(bytype.set); i++) {
		let e = bytype.set[i];
		if (!is_enabled(e.sec)) continue;
		sets[e.name] = { kind: str_of(opt(e.sec, "set", "kind")) == "ip" ? "ip" : "domain", index: e.index };
	}
	if (bytype.sequence != null) for (let i = 0; i < length(bytype.sequence); i++) {
		let e = bytype.sequence[i];
		if (!is_enabled(e.sec)) continue;
		seqs[e.name] = { auto: to_bool(opt(e.sec, "sequence", "auto")), index: e.index };
	}
	if (bytype.fallback != null) for (let i = 0; i < length(bytype.fallback); i++) {
		let e = bytype.fallback[i];
		if (!is_enabled(e.sec)) continue;
		fbs[e.name] = { index: e.index };
	}
	if (bytype.upstream != null) for (let i = 0; i < length(bytype.upstream); i++) {
		let e = bytype.upstream[i];
		if (!is_enabled(e.sec)) continue;
		ups[e.name] = { index: e.index };
	}
	if (bytype.upstream_server != null) for (let i = 0; i < length(bytype.upstream_server); i++) {
		let e = bytype.upstream_server[i];
		let group = str_of(opt(e.sec, "upstream_server", "group"));
		if (is_enabled(e.sec)) {
			if (find_section(bytype.upstream == null ? [] : bytype.upstream, group) == null || ups[group] == null) {
				push(errors, e.name + ": group '" + group + "' is missing or disabled");
				continue;
			}
			if (serversByGroup[group] == null) serversByGroup[group] = [];
			push(serversByGroup[group], e);
		}
	}

	let internal = { __cache: (cacheSec != null && is_enabled(cacheSec)), __ecs: (ecsSec != null && is_enabled(ecsSec)), __hosts: false };
	let hostsEntries = [], hostsFiles = [];
	if (hostsSec != null && is_enabled(hostsSec)) {
		hostsEntries = clean_lines(opt(hostsSec, "hosts", "entries"));
		hostsFiles = list_of(opt(hostsSec, "hosts", "files"));
		if (length(hostsEntries) > 0 || length(hostsFiles) > 0) internal.__hosts = true;
	}
	if (ttlMode == "range" && ttlMode != "off" && cacheSec != null && is_enabled(cacheSec)) {}

	// Enabled steps grouped by sequence
	let stepsBySeq = {};
	if (bytype.step != null) for (let i = 0; i < length(bytype.step); i++) {
		let e = bytype.step[i];
		if (!is_enabled(e.sec)) continue;
		let sg = str_of(opt(e.sec, "step", "sequence"));
		if (sg == "" || seqs[sg] == null) {
			if (bytype.sequence != null && find_section(bytype.sequence, sg) != null)
				push(warnings, e.name + ": target sequence '" + sg + "' is disabled; step skipped");
			else
				push(errors, e.name + ": target sequence '" + sg + "' does not exist");
			continue;
		}
		if (stepsBySeq[sg] == null) stepsBySeq[sg] = [];
		push(stepsBySeq[sg], e);
	}
	for (let sg in stepsBySeq) {
		let arr = stepsBySeq[sg];
		// sort by order then UCI index
		for (let i = 1; i < length(arr); i++) {
			let x = arr[i];
			let xo = int_val(opt(x.sec, "step", "order"));
			let j = i - 1;
			while (j >= 0 && (int_val(opt(arr[j].sec, "step", "order")) > xo ||
				(int_val(opt(arr[j].sec, "step", "order")) == xo && arr[j].index > x.index))) {
				arr[j + 1] = arr[j]; j--;
			}
			arr[j + 1] = x;
		}
	}

	// Validate sequence steps & collect dependencies
	let deps = {}; // node -> {tag: 1}
	let node_index = {};
	for (let sg in seqs) {
		deps[sg] = {};
		node_index[sg] = seqs[sg].index;
		let arr = stepsBySeq[sg] == null ? [] : stepsBySeq[sg];
		for (let i = 0; i < length(arr); i++) {
			let e = arr[i];
			let matches = list_of(opt(e.sec, "step", "matches"));
			for (let j = 0; j < length(matches); j++) {
				check_refs(sg, matches[j], sets, errors, e.name + ".matches[" + j + "]");
			}
			let exec = str_of(opt(e.sec, "step", "exec"));
			let dep = check_exec_refs(exec, seqs, fbs, ups, sets, errors, e.name + ".exec");
			if (dep != null && dep != sg) deps[sg][dep] = 1;
		}
	}
	// Fallbacks
	if (bytype.fallback != null) for (let i = 0; i < length(bytype.fallback); i++) {
		let e = bytype.fallback[i];
		if (!is_enabled(e.sec)) continue;
		deps[e.name] = {};
		node_index[e.name] = e.index;
		let p = str_of(opt(e.sec, "fallback", "primary"));
		let s = str_of(opt(e.sec, "fallback", "secondary"));
		for (let k = 0; k < 2; k++) {
			let t = k == 0 ? p : s;
			let field = k == 0 ? "primary" : "secondary";
			if (t == "") { push(errors, e.name + "." + field + ": is required for an enabled fallback"); continue; }
			let ok = ups[t] != null || seqs[t] != null || fbs[t] != null;
			if (!ok) push(errors, e.name + "." + field + ": '" + t + "' is not an enabled forward/sequence/fallback");
			else if (seqs[t] != null || fbs[t] != null) {
				if (t != e.name) deps[e.name][t] = 1;
			}
		}
	}
	// Topological order of sequences + fallbacks
	let all_nodes = [];
	for (let sg in seqs) push(all_nodes, sg);
	for (let fb in fbs) push(all_nodes, fb);
	let indeg = {};
	let dependents = {};
	for (let i = 0; i < length(all_nodes); i++) { indeg[all_nodes[i]] = 0; dependents[all_nodes[i]] = []; }
	for (let n in deps) {
		for (let d in deps[n]) {
			if (indeg[d] == null) continue;
			indeg[n] = indeg[n] + 1;
			push(dependents[d], n);
		}
	}
	let ready = [];
	for (let i = 0; i < length(all_nodes); i++) if (indeg[all_nodes[i]] == 0) push(ready, all_nodes[i]);
	let order = [];
	while (length(ready) > 0) {
		// pick the ready node with the smallest (index, name) for determinism
		let best = 0;
		for (let i = 1; i < length(ready); i++) {
			let a = ready[i], b = ready[best];
			if (node_index[a] < node_index[b] || (node_index[a] == node_index[b] && a < b)) best = i;
		}
		let n = ready[best];
		let rest = [];
		for (let i = 0; i < length(ready); i++) if (i != best) push(rest, ready[i]);
		ready = rest;
		push(order, n);
		let ds = dependents[n];
		for (let i = 0; i < length(ds); i++) {
			let d = ds[i];
			indeg[d] = indeg[d] - 1;
			if (indeg[d] == 0) push(ready, d);
		}
	}
	if (length(order) != length(all_nodes)) {
		let cyc = [];
		for (let i = 0; i < length(all_nodes); i++) if (indeg[all_nodes[i]] > 0) push(cyc, all_nodes[i]);
		push(errors, "sequence/fallback dependency cycle involving: " + join(", ", cyc));
	}

	// Listeners validation
	let listeners = bytype.listener == null ? [] : bytype.listener;
	let bind_seen = {};
	for (let i = 0; i < length(listeners); i++) {
		let e = listeners[i];
		if (!is_enabled(e.sec)) continue;
		let entry = str_of(opt(e.sec, "listener", "entry"));
		if (seqs[entry] == null) push(errors, e.name + ".entry: sequence '" + entry + "' does not exist or is disabled");
		let proto = str_of(opt(e.sec, "listener", "protocol"));
		let cert = str_of(opt(e.sec, "listener", "cert"));
		let key = str_of(opt(e.sec, "listener", "key"));
		if ((proto == "dot" || proto == "doq") && (cert == "" || key == "")) {
			push(errors, e.name + ": protocol '" + proto + "' requires cert and key");
		}
		if ((cert == "") != (key == "")) push(errors, e.name + ": cert and key must be provided together");
		let family = (proto == "udp" || proto == "doq") ? "udp" : "tcp";
		let host = str_of(opt(e.sec, "listener", "listen"));
		let port = int_val(opt(e.sec, "listener", "port"));
		let key2 = family + ":" + port;
		if (bind_seen[key2] == null) bind_seen[key2] = [];
		for (let j = 0; j < length(bind_seen[key2]); j++) {
			let other = bind_seen[key2][j];
			let wild = (h) => (h == "0.0.0.0" || h == "::" || h == "");
			if (host == other.host || wild(host) || wild(other.host)) {
				push(errors, e.name + ": " + family + " port " + port + " conflicts with listener '" + other.name + "'");
			}
		}
		push(bind_seen[key2], { name: e.name, host: host });
	}

	// Build YAML object
	let yroot = {};
	let logObj = { level: str_of(opt(mainSec, "main", "log_level")) };
	let logFile = str_of(opt(mainSec, "main", "log_file"));
	if (logFile != "") logObj.file = logFile;
	if (to_bool(opt(mainSec, "main", "log_production"))) logObj.production = true;
	yroot.log = logObj;
	let apiListen = str_of(opt(mainSec, "main", "api_listen"));
	if (apiListen != "") yroot.api = { http: apiListen };

	let plugins = [];
	// internal cache
	if (internal.__cache) {
		let a = { size: int_val(opt(cacheSec, "cache", "size")) };
		let lz = int_val(opt(cacheSec, "cache", "lazy_cache_ttl"));
		if (lz > 0) a.lazy_cache_ttl = lz;
		let df = str_of(opt(cacheSec, "cache", "dump_file"));
		if (df != "") {
			a.dump_file = df;
			a.dump_interval = int_val(opt(cacheSec, "cache", "dump_interval"));
		}
		push(plugins, { tag: "__cache", type: "cache", args: a });
	}
	if (internal.__ecs) {
		let a = { forward: to_bool(opt(ecsSec, "ecs", "forward")), send: to_bool(opt(ecsSec, "ecs", "send")) };
		let preset = str_of(opt(ecsSec, "ecs", "preset"));
		if (preset != "") {
			a.preset = preset;
			a.mask4 = int_val(opt(ecsSec, "ecs", "mask4"));
			a.mask6 = int_val(opt(ecsSec, "ecs", "mask6"));
		}
		push(plugins, { tag: "__ecs", type: "ecs_handler", args: a });
	}
	if (internal.__hosts) {
		let a = {};
		if (length(hostsEntries) > 0) a.entries = hostsEntries;
		if (length(hostsFiles) > 0) a.files = hostsFiles;
		push(plugins, { tag: "__hosts", type: "hosts", args: a });
	}
	// sets
	if (bytype.set != null) for (let i = 0; i < length(bytype.set); i++) {
		let e = bytype.set[i];
		if (!is_enabled(e.sec)) continue;
		let kind = str_of(opt(e.sec, "set", "kind")) == "ip" ? "ip" : "domain";
		let a = {};
		let exps = clean_lines(opt(e.sec, "set", "exps"));
		let files = list_of(opt(e.sec, "set", "files"));
		if (length(exps) > 0) a.exps = exps;
		if (length(files) > 0) a.files = files;
		if (length(exps) == 0 && length(files) == 0) push(warnings, e.name + ": enabled set has no exps or files");
		push(plugins, { tag: e.name, type: kind == "ip" ? "ip_set" : "domain_set", args: a });
	}
	// forwards
	if (bytype.upstream != null) for (let i = 0; i < length(bytype.upstream); i++) {
		let e = bytype.upstream[i];
		if (!is_enabled(e.sec)) continue;
		let srv = serversByGroup[e.name] == null ? [] : serversByGroup[e.name];
		let us = [];
		let seenTags = {};
		for (let j = 0; j < length(srv); j++) {
			let se = srv[j];
			let tag = str_of(opt(se.sec, "upstream_server", "tag"));
			if (tag == "") tag = se.name;
			if (seenTags[tag] != null) push(errors, se.name + ": duplicate upstream tag '" + tag + "' in group " + e.name);
			seenTags[tag] = 1;
			let addr = str_of(opt(se.sec, "upstream_server", "addr"));
			if (addr == "") { push(errors, se.name + ".addr: is required"); continue; }
			let u = { tag: tag, addr: addr };
			let da = str_of(opt(se.sec, "upstream_server", "dial_addr"));
			if (da != "") u.dial_addr = da;
			let it = int_val(opt(se.sec, "upstream_server", "idle_timeout"));
			if (it > 0) u.idle_timeout = it;
			if (to_bool(opt(se.sec, "upstream_server", "enable_pipeline"))) u.enable_pipeline = true;
			if (to_bool(opt(se.sec, "upstream_server", "enable_http3"))) u.enable_http3 = true;
			if (to_bool(opt(se.sec, "upstream_server", "insecure_skip_verify"))) u.insecure_skip_verify = true;
			let sk = str_of(opt(se.sec, "upstream_server", "socks5"));
			if (sk != "") u.socks5 = sk;
			let sm = int_val(opt(se.sec, "upstream_server", "so_mark"));
			if (sm > 0) u.so_mark = sm;
			let bd = str_of(opt(se.sec, "upstream_server", "bind_to_device"));
			if (bd != "") u.bind_to_device = bd;
			let bs = str_of(opt(se.sec, "upstream_server", "bootstrap"));
			if (bs != "") { u.bootstrap = bs; u.bootstrap_version = int_val(opt(se.sec, "upstream_server", "bootstrap_version")); }
			push(us, u);
		}
		if (length(us) == 0) { push(errors, e.name + ": enabled upstream group has no enabled servers"); continue; }
		let a = { upstreams: us };
		let c = int_val(opt(e.sec, "upstream", "concurrent"));
		if (c > 0) a.concurrent = c;
		let gs = str_of(opt(e.sec, "upstream", "socks5"));
		if (gs != "") a.socks5 = gs;
		let gm = int_val(opt(e.sec, "upstream", "so_mark"));
		if (gm > 0) a.so_mark = gm;
		let gd = str_of(opt(e.sec, "upstream", "bind_to_device"));
		if (gd != "") a.bind_to_device = gd;
		let gb = str_of(opt(e.sec, "upstream", "bootstrap"));
		if (gb != "") { a.bootstrap = gb; a.bootstrap_version = int_val(opt(e.sec, "upstream", "bootstrap_version")); }
		push(plugins, { tag: e.name, type: "forward", args: a });
	}
	// sequences + fallbacks in topological order
	let effective = {};
	let query_log = to_bool(opt(mainSec, "main", "query_log"));
	for (let oi = 0; oi < length(order); oi++) {
		let name = order[oi];
		if (fbs[name] != null) {
			let e = section_entry(bytype.fallback, name);
			let a = {
				primary: str_of(opt(e.sec, "fallback", "primary")),
				secondary: str_of(opt(e.sec, "fallback", "secondary")),
				threshold: int_val(opt(e.sec, "fallback", "threshold"))
			};
			if (to_bool(opt(e.sec, "fallback", "always_standby"))) a.always_standby = true;
			push(plugins, { tag: name, type: "fallback", args: a });
			continue;
		}
		let e = section_entry(bytype.sequence, name);
		let auto = to_bool(opt(e.sec, "sequence", "auto"));
		let rules = [];
		if (auto) {
			if (query_log) push(rules, { exec: "query_summary query summary" });
			push(rules, { exec: "metrics_collector q_" + name });
			if (internal.__ecs) push(rules, { exec: "$__ecs" });
			// hosts runs before cache so local records always win; hosts is a plain
			// executable and needs the following has_resp check to stop the chain.
			if (internal.__hosts) push(rules, { exec: "$__hosts" });
			if (internal.__cache) push(rules, { exec: "$__cache" });
			if (internal.__hosts) {
				push(rules, { matches: ["has_resp"], exec: "accept" });
			}
		}
		let arr = stepsBySeq[name] == null ? [] : stepsBySeq[name];
		for (let i = 0; i < length(arr); i++) {
			let se = arr[i];
			let rule = {};
			let ms = list_of(opt(se.sec, "step", "matches"));
			let mm = [];
			for (let j = 0; j < length(ms); j++) { let t = trim(str_of(ms[j])); if (t != "") push(mm, t); }
			if (length(mm) > 0) rule.matches = mm;
			rule.exec = trim(str_of(opt(se.sec, "step", "exec")));
			push(rules, rule);
		}
		if (auto && cacheSec != null && is_enabled(cacheSec)) {
			if (ttlMode == "fix") push(rules, { exec: "ttl " + ttlFix });
			else if (ttlMode == "range") push(rules, { exec: "ttl " + ttlMin + "-" + ttlMax });
		}
		if (auto && length(rules) == 0) push(warnings, name + ": auto sequence has no effective rules");
		// [意图] auto sequence order: query_summary, metrics, ecs, hosts, cache, user steps, ttl.
		// hosts runs before cache so local records always win; hosts is a plain executable and needs has_resp+accept.
		effective[name] = rules;
		push(plugins, { tag: name, type: "sequence", args: rules });
	}
	// servers last
	if (opts.no_servers !== true) {
		for (let i = 0; i < length(listeners); i++) {
			let e = listeners[i];
			if (!is_enabled(e.sec)) continue;
			let proto = str_of(opt(e.sec, "listener", "protocol"));
			let entry = str_of(opt(e.sec, "listener", "entry"));
			let host = str_of(opt(e.sec, "listener", "listen"));
			let port = int_val(opt(e.sec, "listener", "port"));
			let listen = join_hostport(host, port);
			let cert = str_of(opt(e.sec, "listener", "cert"));
			let key = str_of(opt(e.sec, "listener", "key"));
			let it = int_val(opt(e.sec, "listener", "idle_timeout"));
			let tag = "__srv_" + e.name;
			if (proto == "udp") {
				push(plugins, { tag: tag, type: "udp_server", args: { entry: entry, listen: listen } });
			} else if (proto == "tcp" || proto == "dot") {
				let a = { entry: entry, listen: listen };
				if (cert != "") { a.cert = cert; a.key = key; }
				if (it > 0) a.idle_timeout = it;
				push(plugins, { tag: tag, type: "tcp_server", args: a });
			} else if (proto == "doh") {
				let path = str_of(opt(e.sec, "listener", "path"));
				let execs = [{ exec: entry, path: path == "" ? "/dns-query" : path }];
				let a = { entries: execs, listen: listen };
				if (cert != "") { a.cert = cert; a.key = key; }
				let hdr = str_of(opt(e.sec, "listener", "src_ip_header"));
				if (hdr != "") a.src_ip_header = hdr;
				if (it > 0) a.idle_timeout = it;
				push(plugins, { tag: tag, type: "http_server", args: a });
			} else if (proto == "doq") {
				let a = { entry: entry, listen: listen };
				if (cert != "") { a.cert = cert; a.key = key; }
				if (it > 0) a.idle_timeout = it;
				push(plugins, { tag: tag, type: "quic_server", args: a });
			}
		}
	}

	yroot.plugins = plugins;
	let yaml;
	try {
		let lines = yaml_node_lines(yroot, 0, false);
		yaml = join("\n", lines) + "\n";
	} catch (e) {
		push(errors, "yaml render failed: " + e);
		yaml = "";
	}

	// summary
	let summary = {
		version: VERSION,
		log_level: str_of(opt(mainSec, "main", "log_level")),
		log_file: logFile,
		api_listen: apiListen,
		query_log: query_log,
		cache: { enabled: internal.__cache, size: cacheSec != null ? int_val(opt(cacheSec, "cache", "size")) : 0, ttl_mode: ttlMode },
		ecs: { enabled: internal.__ecs },
		hosts: { enabled: internal.__hosts, entries: length(hostsEntries) },
		sets: 0, upstreams: 0, upstream_servers: 0, sequences: 0, fallbacks: 0, steps: 0, listeners: 0,
		effective: effective
	};
	for (let t in bytype) {
		let n = 0;
		for (let i = 0; i < length(bytype[t]); i++) if (is_enabled(bytype[t][i].sec)) n++;
		if (t == "set") summary.sets = n;
		else if (t == "upstream") summary.upstreams = n;
		else if (t == "upstream_server") summary.upstream_servers = n;
		else if (t == "sequence") summary.sequences = n;
		else if (t == "fallback") summary.fallbacks = n;
		else if (t == "step") summary.steps = n;
		else if (t == "listener") summary.listeners = n;
	}
	return { ok: length(errors) == 0, errors: errors, warnings: warnings, yaml: yaml, summary: summary, effective: effective };
}
