// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// mosdns-helper: lightweight diagnostics for luci-app-mosdns
// 轻量诊断辅助程序：DNS 查询、TCP 探测、v2fly dat 解析与转换。
// 由 rpcd 后端以固定子命令 + 严格参数校验调用，不接受 shell 拼接。
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#define MAX_MSG 65535
#define MAX_NAME 256

static double now_ms(void) {
	struct timespec ts;
	clock_gettime(CLOCK_MONOTONIC, &ts);
	return (double)ts.tv_sec * 1000.0 + (double)ts.tv_nsec / 1000000.0;
}

static void json_escape(const char *in, size_t len, FILE *out) {
	fputc('"', out);
	for (size_t i = 0; i < len; i++) {
		unsigned char c = (unsigned char)in[i];
		if (c == '"' || c == '\\') { fputc('\\', out); fputc(c, out); }
		else if (c == '\n') fputs("\\n", out);
		else if (c == '\r') fputs("\\r", out);
		else if (c == '\t') fputs("\\t", out);
		else if (c < 0x20 || c >= 0x7f) fprintf(out, "\\u%04x", c);
		else fputc(c, out);
	}
	fputc('"', out);
}

static void json_str(const char *s, FILE *out) { json_escape(s, strlen(s), out); }

// ---------- DNS wire helpers ----------
static int qtype_num(const char *s) {
	if (!s) return -1;
	if (!strcasecmp(s, "A")) return 1;
	if (!strcasecmp(s, "NS")) return 2;
	if (!strcasecmp(s, "CNAME")) return 5;
	if (!strcasecmp(s, "SOA")) return 6;
	if (!strcasecmp(s, "PTR")) return 12;
	if (!strcasecmp(s, "MX")) return 15;
	if (!strcasecmp(s, "TXT")) return 16;
	if (!strcasecmp(s, "AAAA")) return 28;
	if (!strcasecmp(s, "SRV")) return 33;
	if (!strcasecmp(s, "SVCB")) return 64;
	if (!strcasecmp(s, "HTTPS")) return 65;
	if (!strcasecmp(s, "ANY")) return 255;
	return -1;
}

static int encode_name(const char *name, unsigned char *out, size_t cap) {
	size_t n = strlen(name);
	if (n == 0 || n > 253) return -1;
	if (n == 1 && name[0] == '.') { if (cap < 1) return -1; out[0] = 0; return 1; }
	const char *p = name;
	size_t pos = 0;
	while (*p) {
		const char *dot = strchr(p, '.');
		size_t l = dot ? (size_t)(dot - p) : strlen(p);
		if (l == 0 || l > 63 || pos + 1 + l + 1 > cap) return -1;
		out[pos++] = (unsigned char)l;
		memcpy(out + pos, p, l); pos += l;
		if (!dot) break;
		p = dot + 1;
		if (*p == 0) break;
	}
	if (pos + 1 > cap) return -1;
	out[pos++] = 0;
	return (int)pos;
}

// Read a possibly compressed name; returns bytes consumed from offset, or -1.
static int decode_name(const unsigned char *msg, size_t msglen, size_t off, char *out, size_t outcap) {
	size_t pos = off, olen = 0;
	int jumped = 0, consumed = 0, guard = 0;
	while (pos < msglen && guard++ < 128) {
		unsigned char l = msg[pos];
		if ((l & 0xc0) == 0xc0) {
			if (pos + 1 >= msglen) return -1;
			size_t target = ((size_t)(l & 0x3f) << 8) | msg[pos + 1];
			if (!jumped) { consumed = (int)(pos - off) + 2; jumped = 1; }
			if (target >= msglen) return -1;
			pos = target;
			continue;
		}
		if (l & 0xc0) return -1;
		pos++;
		if (l == 0) {
			if (!jumped) consumed = (int)(pos - off);
			break;
		}
		if (pos + l > msglen) return -1;
		if (olen + l + 2 > outcap) return -1;
		if (olen) out[olen++] = '.';
		memcpy(out + olen, msg + pos, l); olen += l;
		pos += l;
	}
	out[olen] = 0;
	return jumped ? consumed : (int)(pos - off);
}

static int read_u16(const unsigned char *p) { return (p[0] << 8) | p[1]; }
static uint32_t read_u32(const unsigned char *p) {
	return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}

static void print_rdata(const unsigned char *msg, size_t msglen, size_t off, int rdlen, int qtype, FILE *out) {
	char buf[MAX_NAME];
	if (qtype == 1 && rdlen == 4) {
		char ip[INET_ADDRSTRLEN];
		inet_ntop(AF_INET, msg + off, ip, sizeof(ip));
		json_str(ip, out);
	} else if (qtype == 28 && rdlen == 16) {
		char ip[INET6_ADDRSTRLEN];
		inet_ntop(AF_INET6, msg + off, ip, sizeof(ip));
		json_str(ip, out);
	} else if (qtype == 2 || qtype == 5 || qtype == 12 || qtype == 39) {
		if (decode_name(msg, msglen, off, buf, sizeof(buf)) >= 0) json_str(buf, out);
		else fputs("null", out);
	} else if (qtype == 15 && rdlen >= 3) {
		fprintf(out, "{\"preference\":%d,\"exchange\":", read_u16(msg + off));
		if (decode_name(msg, msglen, off + 2, buf, sizeof(buf)) >= 0) json_str(buf, out);
		else fputs("null", out);
		fputc('}', out);
	} else if (qtype == 16) {
		size_t pos = off, end = off + rdlen;
		fputs("[", out);
		int first = 1;
		while (pos < end) {
			size_t l = msg[pos++];
			if (pos + l > end) break;
			if (!first) fputc(',', out);
			first = 0;
			json_escape((const char *)msg + pos, l, out);
			pos += l;
		}
		fputs("]", out);
	} else if (qtype == 6) {
		char n1[MAX_NAME], n2[MAX_NAME];
		size_t pos = off;
		int c1 = decode_name(msg, msglen, pos, n1, sizeof(n1)); if (c1 < 0) { fputs("null", out); return; }
		pos += c1;
		int c2 = decode_name(msg, msglen, pos, n2, sizeof(n2)); if (c2 < 0) { fputs("null", out); return; }
		pos += c2;
		if (pos + 20 > (size_t)off + rdlen) { fputs("null", out); return; }
		fputs("{\"mname\":", out); json_str(n1, out);
		fputs(",\"rname\":", out); json_str(n2, out);
		fprintf(out, ",\"serial\":%u,\"refresh\":%u,\"retry\":%u,\"expire\":%u,\"minimum\":%u}",
			read_u32(msg + pos), read_u32(msg + pos + 4), read_u32(msg + pos + 8),
			read_u32(msg + pos + 12), read_u32(msg + pos + 16));
	} else if (qtype == 33 && rdlen >= 7) {
		fprintf(out, "{\"priority\":%d,\"weight\":%d,\"port\":%d,\"target\":", read_u16(msg + off), read_u16(msg + off + 2), read_u16(msg + off + 4));
		if (decode_name(msg, msglen, off + 6, buf, sizeof(buf)) >= 0) json_str(buf, out);
		else fputs("null", out);
		fputc('}', out);
	} else {
		// Unknown / HTTPS / SVCB: hex string preserves evidence for the user
		fputc('"', out);
		for (int i = 0; i < rdlen && i < 512; i++) fprintf(out, "%02x", msg[off + i]);
		fputc('"', out);
	}
}

static int dns_query(const char *server, int port, int tcp, const char *name, int qtype, int timeout_ms, FILE *out) {
	unsigned char q[MAX_MSG];
	size_t qlen = 0;
	memset(q, 0, 12);
	uint16_t id = (uint16_t)((getpid() ^ (int)(now_ms() * 10)) & 0xffff);
	q[0] = id >> 8; q[1] = id & 0xff;
	q[2] = 0x01; // RD
	q[5] = 1;
	qlen = 12;
	int nl = encode_name(name, q + qlen, sizeof(q) - qlen - 4);
	if (nl < 0) { fprintf(out, "{\"ok\":false,\"error\":\"invalid domain name\"}\n"); return 1; }
	qlen += nl;
	q[qlen++] = (qtype >> 8) & 0xff; q[qlen++] = qtype & 0xff;
	q[qlen++] = 0; q[qlen++] = 1; // IN

	struct addrinfo hints, *res = NULL;
	memset(&hints, 0, sizeof(hints));
	hints.ai_family = AF_UNSPEC;
	hints.ai_socktype = tcp ? SOCK_STREAM : SOCK_DGRAM;
	char portstr[16]; snprintf(portstr, sizeof(portstr), "%d", port);
	int gai = getaddrinfo(server, portstr, &hints, &res);
	if (gai != 0 || !res) {
		fprintf(out, "{\"ok\":false,\"error\":\"resolve server failed: %s\"}\n", gai_strerror(gai));
		return 1;
	}
	int fd = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
	if (fd < 0) {
		fprintf(out, "{\"ok\":false,\"error\":\"socket failed: %s\"}\n", strerror(errno));
		freeaddrinfo(res);
		return 1;
	}
	struct timeval tv; tv.tv_sec = timeout_ms / 1000; tv.tv_usec = (timeout_ms % 1000) * 1000;
	setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
	setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
	double t0 = now_ms();
	unsigned char resp[MAX_MSG];
	ssize_t rlen = -1;
	if (!tcp) {
		if (connect(fd, res->ai_addr, res->ai_addrlen) < 0) {
			fprintf(out, "{\"ok\":false,\"error\":\"connect failed: %s\"}\n", strerror(errno));
			close(fd); freeaddrinfo(res); return 1;
		}
		if (send(fd, q, qlen, 0) != (ssize_t)qlen) {
			fprintf(out, "{\"ok\":false,\"error\":\"send failed: %s\"}\n", strerror(errno));
			close(fd); freeaddrinfo(res); return 1;
		}
		rlen = recv(fd, resp, sizeof(resp), 0);
	} else {
		int flags = fcntl(fd, F_GETFL, 0);
		fcntl(fd, F_SETFL, flags | O_NONBLOCK);
		int cr = connect(fd, res->ai_addr, res->ai_addrlen);
		if (cr < 0 && errno != EINPROGRESS) {
			fprintf(out, "{\"ok\":false,\"error\":\"connect failed: %s\"}\n", strerror(errno));
			close(fd); freeaddrinfo(res); return 1;
		}
		struct pollfd pfd = { .fd = fd, .events = POLLOUT };
		if (poll(&pfd, 1, timeout_ms) <= 0) {
			fprintf(out, "{\"ok\":false,\"error\":\"connect timeout\"}\n");
			close(fd); freeaddrinfo(res); return 1;
		}
		int soerr = 0; socklen_t sl = sizeof(soerr);
		getsockopt(fd, SOL_SOCKET, SO_ERROR, &soerr, &sl);
		if (soerr != 0) {
			fprintf(out, "{\"ok\":false,\"error\":\"connect failed: %s\"}\n", strerror(soerr));
			close(fd); freeaddrinfo(res); return 1;
		}
		fcntl(fd, F_SETFL, flags & ~O_NONBLOCK);
		unsigned char lenbuf[2] = { (unsigned char)(qlen >> 8), (unsigned char)(qlen & 0xff) };
		if (send(fd, lenbuf, 2, MSG_NOSIGNAL) != 2 || send(fd, q, qlen, MSG_NOSIGNAL) != (ssize_t)qlen) {
			fprintf(out, "{\"ok\":false,\"error\":\"send failed: %s\"}\n", strerror(errno));
			close(fd); freeaddrinfo(res); return 1;
		}
		unsigned char lenbuf2[2];
		ssize_t got = recv(fd, lenbuf2, 2, MSG_WAITALL);
		if (got == 2) {
			size_t want = ((size_t)lenbuf2[0] << 8) | lenbuf2[1];
			if (want > sizeof(resp)) want = sizeof(resp);
			rlen = recv(fd, resp, want, MSG_WAITALL);
			if (rlen < 0) rlen = -1;
		}
	}
	double elapsed = now_ms() - t0;
	close(fd); freeaddrinfo(res);
	if (rlen < 12) {
		fprintf(out, "{\"ok\":false,\"error\":\"no/short response\"}\n");
		return 1;
	}
	int rcode = resp[3] & 0x0f;
	int qd = read_u16(resp + 4), an = read_u16(resp + 6), ns = read_u16(resp + 8), ar = read_u16(resp + 10);
	int tc = (resp[2] & 0x02) != 0;
	fprintf(out, "{\"ok\":true,\"elapsed_ms\":%.2f,\"rcode\":%d,\"flags\":{\"tc\":%s,\"ra\":%s,\"aa\":%s},\"answers\":[",
		elapsed, rcode, tc ? "true" : "false", (resp[3] & 0x80) ? "true" : "false", (resp[2] & 0x04) ? "true" : "false");
	size_t off = 12;
	char nm[MAX_NAME];
	for (int i = 0; i < qd && off < (size_t)rlen; i++) {
		int c = decode_name(resp, rlen, off, nm, sizeof(nm)); if (c < 0) break; off += c + 4;
	}
	int first = 1;
	for (int i = 0; i < an + ns + ar && off < (size_t)rlen; i++) {
		int c = decode_name(resp, rlen, off, nm, sizeof(nm)); if (c < 0) break; off += c;
		if (off + 10 > (size_t)rlen) break;
		int type = read_u16(resp + off), cls = read_u16(resp + off + 2);
		uint32_t ttl = read_u32(resp + off + 4);
		int rdlen = read_u16(resp + off + 8);
		off += 10;
		if (off + rdlen > (size_t)rlen) break;
		if (i < an) {
			if (!first) fputc(',', out);
			first = 0;
			fputs("{\"name\":", out); json_str(nm, out);
			fprintf(out, ",\"type\":%d,\"class\":%d,\"ttl\":%u,\"data\":", type, cls, ttl);
			print_rdata(resp, rlen, off, rdlen, type, out);
			fputc('}', out);
		}
		off += rdlen;
	}
	fputs("]}\n", out);
	return 0;
}

// ---------- TCP latency probe ----------
static int tcp_probe(const char *host, int port, int timeout_ms) {
	struct addrinfo hints, *res = NULL;
	memset(&hints, 0, sizeof(hints));
	hints.ai_family = AF_UNSPEC;
	hints.ai_socktype = SOCK_STREAM;
	char portstr[16]; snprintf(portstr, sizeof(portstr), "%d", port);
	int gai = getaddrinfo(host, portstr, &hints, &res);
	if (gai != 0 || !res) {
		printf("{\"ok\":false,\"error\":\"resolve failed: %s\"}\n", gai_strerror(gai));
		return 1;
	}
	double t0 = now_ms();
	int fd = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
	if (fd < 0) { printf("{\"ok\":false,\"error\":\"socket failed\"}\n"); freeaddrinfo(res); return 1; }
	int flags = fcntl(fd, F_GETFL, 0);
	fcntl(fd, F_SETFL, flags | O_NONBLOCK);
	int cr = connect(fd, res->ai_addr, res->ai_addrlen);
	int err = 0;
	if (cr < 0 && errno != EINPROGRESS) err = errno;
	else if (cr < 0) {
		struct pollfd pfd = { .fd = fd, .events = POLLOUT };
		if (poll(&pfd, 1, timeout_ms) <= 0) err = ETIMEDOUT;
		else {
			int soerr = 0; socklen_t sl = sizeof(soerr);
			getsockopt(fd, SOL_SOCKET, SO_ERROR, &soerr, &sl);
			if (soerr) err = soerr;
		}
	}
	double elapsed = now_ms() - t0;
	close(fd); freeaddrinfo(res);
	if (err) {
		printf("{\"ok\":false,\"elapsed_ms\":%.2f,\"error\":\"%s\"}\n", elapsed, strerror(err));
		return 1;
	}
	printf("{\"ok\":true,\"elapsed_ms\":%.2f}\n", elapsed);
	return 0;
}

// ---------- v2fly dat parser ----------
static int read_varint(const unsigned char *buf, size_t len, size_t *pos, uint64_t *out) {
	uint64_t v = 0; int shift = 0;
	while (*pos < len && shift < 64) {
		unsigned char b = buf[(*pos)++];
		v |= (uint64_t)(b & 0x7f) << shift;
		if (!(b & 0x80)) { *out = v; return 0; }
		shift += 7;
	}
	return -1;
}

typedef struct {
	char code[128];
	int count;
} geo_cat_t;

static int scan_dat(const unsigned char *buf, size_t len, int is_site, geo_cat_t **cats_out, int *ncat_out) {
	size_t pos = 0;
	int n = 0, cap = 0;
	geo_cat_t *cats = NULL;
	while (pos < len) {
		if (buf[pos] != 0x0a) return -1;
		pos++;
		uint64_t flen = 0;
		if (read_varint(buf, len, &pos, &flen) != 0 || pos + flen > len) return -1;
		size_t fstart = pos, fend = pos + (size_t)flen;
		pos = fend;
		char code[128] = "";
		int entries = 0;
		size_t p = fstart;
		while (p < fend) {
			uint64_t tag = 0;
			if (read_varint(buf, fend, &p, &tag) != 0) return -1;
			int field = (int)(tag >> 3), wire = (int)(tag & 7);
			if (wire == 0) {
				uint64_t v;
				if (read_varint(buf, fend, &p, &v) != 0) return -1;
				(void)v;
			} else if (wire == 2) {
				uint64_t l = 0;
				if (read_varint(buf, fend, &p, &l) != 0 || p + l > fend) return -1;
				if (field == 1) {
					size_t cl = l < sizeof(code) - 1 ? (size_t)l : sizeof(code) - 1;
					memcpy(code, buf + p, cl); code[cl] = 0;
				} else if (field == 2) {
					if (is_site) {
						size_t dp = p, de = p + (size_t)l;
						while (dp < de) {
							uint64_t dt = 0;
							if (read_varint(buf, de, &dp, &dt) != 0) return -1;
							int df = (int)(dt >> 3), dw = (int)(dt & 7);
							if (dw == 0) { uint64_t v; if (read_varint(buf, de, &dp, &v) != 0) return -1; }
							else if (dw == 2) { uint64_t dl; if (read_varint(buf, de, &dp, &dl) != 0 || dp + dl > de) return -1; dp += dl; }
							else if (dw == 5) { if (dp + 4 > de) return -1; dp += 4; }
							else if (dw == 1) { if (dp + 8 > de) return -1; dp += 8; }
							else return -1;
							(void)df;
						}
						entries++;
					} else {
						size_t dp = p, de = p + (size_t)l;
						while (dp < de) {
							uint64_t dt = 0;
							if (read_varint(buf, de, &dp, &dt) != 0) return -1;
							int dw = (int)(dt & 7);
							if (dw == 0) { uint64_t v; if (read_varint(buf, de, &dp, &v) != 0) return -1; }
							else if (dw == 2) { uint64_t dl; if (read_varint(buf, de, &dp, &dl) != 0 || dp + dl > de) return -1; dp += dl; }
							else return -1;
						}
						entries++;
					}
				}
				p += (size_t)l;
			} else if (wire == 1) { if (p + 8 > fend) return -1; p += 8; }
			else if (wire == 5) { if (p + 4 > fend) return -1; p += 4; }
			else return -1;
		}
		if (code[0]) {
			int found = -1;
			for (int i = 0; i < n; i++) if (!strcasecmp(cats[i].code, code)) { found = i; break; }
			if (found >= 0) cats[found].count += entries;
			else {
				if (n == cap) { cap = cap ? cap * 2 : 32; cats = realloc(cats, (size_t)cap * sizeof(geo_cat_t)); if (!cats) return -1; }
				snprintf(cats[n].code, sizeof(cats[n].code), "%s", code);
				cats[n].count = entries;
				n++;
			}
		}
	}
	*cats_out = cats; *ncat_out = n;
	return 0;
}

static int geo_list(const char *file, int is_site) {
	FILE *f = fopen(file, "rb");
	if (!f) { printf("{\"ok\":false,\"error\":\"cannot open file\"}\n"); return 1; }
	struct stat st; if (fstat(fileno(f), &st) != 0) { fclose(f); printf("{\"ok\":false,\"error\":\"stat failed\"}\n"); return 1; }
	if (st.st_size <= 0 || st.st_size > 128 * 1024 * 1024) { fclose(f); printf("{\"ok\":false,\"error\":\"file size invalid\"}\n"); return 1; }
	unsigned char *buf = malloc((size_t)st.st_size);
	if (!buf) { fclose(f); printf("{\"ok\":false,\"error\":\"out of memory\"}\n"); return 1; }
	size_t got = fread(buf, 1, (size_t)st.st_size, f);
	fclose(f);
	if (got != (size_t)st.st_size) { free(buf); printf("{\"ok\":false,\"error\":\"read failed\"}\n"); return 1; }
	geo_cat_t *cats = NULL; int n = 0;
	int rc = scan_dat(buf, got, is_site, &cats, &n);
	free(buf);
	if (rc != 0) { free(cats); printf("{\"ok\":false,\"error\":\"invalid dat format\"}\n"); return 1; }
	printf("{\"ok\":true,\"kind\":\"%s\",\"size\":%lld,\"categories\":[", is_site ? "geosite" : "geoip", (long long)st.st_size);
	for (int i = 0; i < n; i++) {
		if (i) putchar(',');
		printf("{\"name\":"); json_str(cats[i].code, stdout);
		printf(",\"count\":%d}", cats[i].count);
	}
	printf("]}\n");
	free(cats);
	return 0;
}

static int geo_extract(const char *file, int is_site, const char *category, const char *outfile) {
	FILE *f = fopen(file, "rb");
	if (!f) { printf("{\"ok\":false,\"error\":\"cannot open dat\"}\n"); return 1; }
	struct stat st; if (fstat(fileno(f), &st) != 0 || st.st_size <= 0 || st.st_size > 128 * 1024 * 1024) {
		fclose(f); printf("{\"ok\":false,\"error\":\"invalid file size\"}\n"); return 1;
	}
	unsigned char *buf = malloc((size_t)st.st_size);
	if (!buf) { fclose(f); printf("{\"ok\":false,\"error\":\"out of memory\"}\n"); return 1; }
	size_t got = fread(buf, 1, (size_t)st.st_size, f);
	fclose(f);
	if (got != (size_t)st.st_size) { free(buf); printf("{\"ok\":false,\"error\":\"read failed\"}\n"); return 1; }
	FILE *out = fopen(outfile, "wb");
	if (!out) { free(buf); printf("{\"ok\":false,\"error\":\"cannot open output\"}\n"); return 1; }
	size_t pos = 0; int found = 0, lines = 0; int bad = 0;
	while (pos < got) {
		if (buf[pos] != 0x0a) { bad = 1; break; }
		pos++;
		uint64_t flen = 0;
		if (read_varint(buf, got, &pos, &flen) != 0 || pos + flen > got) { bad = 1; break; }
		size_t fstart = pos, fend = pos + (size_t)flen;
		pos = fend;
		char code[128] = "";
		size_t p = fstart;
		int matched = 0;
		while (p < fend) {
			uint64_t tag = 0;
			if (read_varint(buf, fend, &p, &tag) != 0) { bad = 1; break; }
			int field = (int)(tag >> 3), wire = (int)(tag & 7);
			if (wire == 0) { uint64_t v; if (read_varint(buf, fend, &p, &v) != 0) { bad = 1; break; } }
			else if (wire == 2) {
				uint64_t l = 0;
				if (read_varint(buf, fend, &p, &l) != 0 || p + l > fend) { bad = 1; break; }
				if (field == 1) {
					size_t cl = l < sizeof(code) - 1 ? (size_t)l : sizeof(code) - 1;
					memcpy(code, buf + p, cl); code[cl] = 0;
					matched = !strcasecmp(code, category);
				} else if (field == 2 && matched) {
					size_t q = p, qe = p + (size_t)l;
					if (is_site) {
						int dtype = -1; char val[1024] = "";
						while (q < qe) {
							uint64_t dt = 0;
							if (read_varint(buf, qe, &q, &dt) != 0) { bad = 1; break; }
							int df = (int)(dt >> 3), dw = (int)(dt & 7);
							if (dw == 0) {
								uint64_t v;
								if (read_varint(buf, qe, &q, &v) != 0) { bad = 1; break; }
								if (df == 1) dtype = (int)v;
							} else if (dw == 2) {
								uint64_t dl;
								if (read_varint(buf, qe, &q, &dl) != 0 || q + dl > qe) { bad = 1; break; }
								if (df == 2) {
									size_t vl = dl < sizeof(val) - 1 ? (size_t)dl : sizeof(val) - 1;
									memcpy(val, buf + q, vl); val[vl] = 0;
								}
								q += (size_t)dl;
							} else { bad = 1; break; }
						}
						const char *prefix = NULL;
						if (dtype == 0) prefix = "keyword:";
						else if (dtype == 1) prefix = "regexp:";
						else if (dtype == 2) prefix = "domain:";
						else if (dtype == 3) prefix = "full:";
						else if (dtype == -1) { prefix = "domain:"; }
						if (prefix && val[0] && !strchr(val, '\n') && !strchr(val, '\r')) {
							fprintf(out, "%s%s\n", prefix, val);
							lines++;
						}
					} else {
						unsigned char ip[16] = {0}; int iplen = 0; int prefix = -1;
						while (q < qe) {
							uint64_t dt = 0;
							if (read_varint(buf, qe, &q, &dt) != 0) { bad = 1; break; }
							int df = (int)(dt >> 3), dw = (int)(dt & 7);
							if (dw == 0) {
								uint64_t v;
								if (read_varint(buf, qe, &q, &v) != 0) { bad = 1; break; }
								if (df == 2) prefix = (int)v;
							} else if (dw == 2) {
								uint64_t dl;
								if (read_varint(buf, qe, &q, &dl) != 0 || q + dl > qe) { bad = 1; break; }
								if (df == 1 && dl <= 16) { memcpy(ip, buf + q, (size_t)dl); iplen = (int)dl; }
								q += (size_t)dl;
							} else { bad = 1; break; }
						}
						char ips[INET6_ADDRSTRLEN];
						if (iplen == 4 && prefix >= 0 && prefix <= 32 && inet_ntop(AF_INET, ip, ips, sizeof(ips))) {
							fprintf(out, "%s/%d\n", ips, prefix); lines++;
						} else if (iplen == 16 && prefix >= 0 && prefix <= 128 && inet_ntop(AF_INET6, ip, ips, sizeof(ips))) {
							fprintf(out, "%s/%d\n", ips, prefix); lines++;
						}
					}
				}
				p += (size_t)l;
			} else if (wire == 1) { if (p + 8 > fend) { bad = 1; break; } p += 8; }
			else if (wire == 5) { if (p + 4 > fend) { bad = 1; break; } p += 4; }
			else { bad = 1; break; }
		}
		if (matched) found = 1;
		if (bad) break;
	}
	fclose(out);
	free(buf);
	if (bad) { printf("{\"ok\":false,\"error\":\"invalid or truncated dat\"}\n"); return 1; }
	if (!found) { printf("{\"ok\":false,\"error\":\"category not found\"}\n"); unlink(outfile); return 1; }
	printf("{\"ok\":true,\"category\":"); json_str(category, stdout);
	printf(",\"lines\":%d}\n", lines);
	return 0;
}

static void usage(void) {
	fprintf(stderr, "usage: mosdns-helper dns <server> <port> <udp|tcp> <name> <qtype> [timeout_ms]\n"
		"       mosdns-helper probe <host> <port> [timeout_ms]\n"
		"       mosdns-helper geo list <file> <geosite|geoip>\n"
		"       mosdns-helper geo extract <file> <geosite|geoip> <category> <outfile>\n");
}

int main(int argc, char **argv) {
	if (argc < 2) { usage(); return 2; }
	if (!strcmp(argv[1], "dns")) {
		if (argc < 7 || argc > 8) { usage(); return 2; }
		int port = atoi(argv[3]);
		if (port < 1 || port > 65535) { printf("{\"ok\":false,\"error\":\"invalid port\"}\n"); return 2; }
		int tcp = !strcmp(argv[4], "tcp") ? 1 : (!strcmp(argv[4], "udp") ? 0 : -1);
		if (tcp < 0) { printf("{\"ok\":false,\"error\":\"proto must be udp or tcp\"}\n"); return 2; }
		int qtype = qtype_num(argv[6]);
		if (qtype < 0) { printf("{\"ok\":false,\"error\":\"unsupported qtype\"}\n"); return 2; }
		int timeout = argc == 8 ? atoi(argv[7]) : 3000;
		if (timeout < 100 || timeout > 30000) timeout = 3000;
		return dns_query(argv[2], port, tcp, argv[5], qtype, timeout, stdout);
	}
	if (!strcmp(argv[1], "probe")) {
		if (argc < 4 || argc > 5) { usage(); return 2; }
		int port = atoi(argv[3]);
		if (port < 1 || port > 65535) { printf("{\"ok\":false,\"error\":\"invalid port\"}\n"); return 2; }
		int timeout = argc == 5 ? atoi(argv[4]) : 3000;
		if (timeout < 100 || timeout > 30000) timeout = 3000;
		return tcp_probe(argv[2], port, timeout);
	}
	if (!strcmp(argv[1], "geo")) {
		if (argc < 5) { usage(); return 2; }
		int is_site = !strcmp(argv[4], "geosite") ? 1 : (!strcmp(argv[4], "geoip") ? 0 : -1);
		if (is_site < 0) { printf("{\"ok\":false,\"error\":\"kind must be geosite or geoip\"}\n"); return 2; }
		if (!strcmp(argv[2], "list") && argc == 5) return geo_list(argv[3], is_site);
		if (!strcmp(argv[2], "extract") && argc == 7) return geo_extract(argv[3], is_site, argv[5], argv[6]);
		usage(); return 2;
	}
	usage(); return 2;
}
