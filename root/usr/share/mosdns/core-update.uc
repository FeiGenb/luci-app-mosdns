// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Asynchronous mosdns core updater. Started by the rpcd backend; replaces
// /usr/bin/mosdns atomically and rolls back if the new binary cannot start.
// mosdns 核心升级后台任务：rpcd 后端启动；原子替换 /usr/bin/mosdns，
// 新版本无法启动时自动恢复旧版本。
'use strict';

import { readfile, writefile, unlink, rmdir, rename, chmod, mkdir, mkdtemp, lsdir, popen, access, stat } from 'fs';
import * as lib from '/usr/share/mosdns/lib.uc';

const MOSDNS_BIN = '/usr/bin/mosdns';
const INIT_SCRIPT = '/etc/init.d/mosdns';
const CORE_STATUS_FILE = '/var/run/mosdns-core-update.json';
const CORE_REQUEST_FILE = '/var/run/mosdns-core-update.request.json';
const CORE_LOCK_DIR = '/var/run/mosdns-core-update.lock';
const CORE_BACKUP_DIR = '/etc/mosdns/backups';

function trim(s) {
	if (s == null) return '';
	return replace('' + s, /^\s+|\s+$/g, '');
}

function read_json(path) {
	let raw = readfile(path);
	if (raw == null) return null;
	try {
		let o = json(raw);
		return type(o) == 'object' ? o : null;
	} catch (e) {
		return null;
	}
}

function save_status(st) {
	let raw = sprintf('%J', st);
	let tmp = CORE_STATUS_FILE + '.tmp';
	if (writefile(tmp, raw, 0o600) == null) return false;
	return rename(tmp, CORE_STATUS_FILE) == true;
}

function run(argv) {
	try {
		let p = popen(argv, 'r');
		if (p == null) return { code: -1, output: '' };
		let out = p.read('all');
		let code = p.close();
		return { code: code == null ? -1 : int(code), output: out == null ? '' : '' + out };
	} catch (e) {
		return { code: -1, output: '' + e };
	}
}

function which(name) {
	// Fixed command names only (no user input), so a shell lookup cannot inject.
	let r = run(['/bin/sh', '-c', 'command -v "$1" 2>/dev/null', 'sh', '' + name]);
	let p = trim(r.output);
	if (r.code == 0 && p != '') return p;
	return null;
}

function self_pid() {
	let raw = readfile('/proc/self/stat');
	if (raw == null) return 0;
	let p = split('' + raw, ' ');
	return int(p[0]);
}

function cleanup_tmp(dir) {
	if (dir == null || substr('' + dir, 0, 17) != '/tmp/mosdns-core-') return;
	let rm = which('rm');
	if (rm != null) run([rm, '-rf', '--', '' + dir]);
}

function remove_file(path) {
	if (path == null) return;
	let st = null;
	try { st = stat(path); } catch (e) {}
	if (st != null) unlink(path);
}

function release_job() {
	remove_file(CORE_REQUEST_FILE);
	let st = null;
	try { st = stat(CORE_LOCK_DIR); } catch (e) {}
	if (st != null) rmdir(CORE_LOCK_DIR);
}

function mosdns_running() {
	let pids = lsdir('/proc');
	if (pids == null) return false;
	for (let i = 0; i < length(pids); i++) {
		if (!match('' + pids[i], /^[0-9]+$/)) continue;
		let comm = readfile('/proc/' + pids[i] + '/comm');
		if (comm != null && trim(comm) == 'mosdns') return true;
	}
	return false;
}

function fail(st, error, tmpdir) {
	st.state = 'failed';
	st.error = error;
	st.progress = '';
	st.finished_at = time();
	st.pid = 0;
	save_status(st);
	cleanup_tmp(tmpdir);
	release_job();
	exit(1);
}

function cleanup_core_backups() {
	let names = lsdir(CORE_BACKUP_DIR);
	if (names == null) return;
	for (let i = 0; i < length(names); i++) {
		let n = '' + names[i];
		if (substr(n, 0, 5) == 'core-' && substr(n, length(n) - 4) == '.bin')
			remove_file(CORE_BACKUP_DIR + '/' + n);
	}
}

function check_elf(path, arch) {
	let hdr = readfile(path, 20);
	if (hdr == null || length(hdr) < 20) return 'core binary is too small or unreadable';
	if (ord(substr(hdr, 0, 1)) != 127 || ord(substr(hdr, 1, 1)) != 69 ||
	    ord(substr(hdr, 2, 1)) != 76 || ord(substr(hdr, 3, 1)) != 70)
		return 'downloaded core is not an ELF binary';
	let exp = lib.core_elf_expected(arch);
	if (exp == null) return 'unsupported architecture for ELF verification';
	let cls = ord(substr(hdr, 4, 1));
	let data = ord(substr(hdr, 5, 1));
	let machine = ord(substr(hdr, 18, 1)) + ord(substr(hdr, 19, 1)) * 256;
	if (cls != exp.cls || data != exp.data || machine != exp.machine)
		return 'downloaded ELF architecture does not match ' + arch;
	return null;
}

function main() {
	let req = read_json(CORE_REQUEST_FILE);
	if (req == null) exit(1);
	let pid = self_pid();
	let target = req.target == null ? '' : '' + req.target;
	let local = req.local == null ? '' : '' + req.local;
	let arch = req.arch == null ? '' : '' + req.arch;
	let urls = req.urls == null ? [] : req.urls;
	let ts = req.ts == null ? time() : int(req.ts);
	let st = {
		state: 'starting', pid: pid, local: local, target: target, arch: arch,
		started_at: time(), finished_at: 0, backup: '', error: '', progress: '', rolled_back: false
	};
	if (target == '' || arch == '' || type(urls) != 'array' || length(urls) == 0 || length(urls) > 8)
		fail(st, 'invalid core update request', null);
	if (!save_status(st)) exit(1);

	let curl = which('curl');
	let unzip = which('unzip');
	let cp = which('cp');
	if (curl == null) fail(st, 'curl is not installed', null);
	if (unzip == null) fail(st, 'unzip is not installed', null);
	if (cp == null) fail(st, 'cp is not installed', null);
	if (!access(MOSDNS_BIN)) fail(st, 'installed mosdns binary not found', null);

	let tmpdir = mkdtemp('/tmp/mosdns-core-XXXXXX');
	if (tmpdir == null) fail(st, 'failed to create temporary directory', null);
	let archive = tmpdir + '/core.zip';
	let extdir = tmpdir + '/x';
	if (mkdir(extdir) != true) fail(st, 'failed to create extraction directory', tmpdir);

	// Try each configured mirror; errors stay generic so URL query tokens cannot leak.
	let downloaded = false;
	let lastErr = '';
	for (let i = 0; i < length(urls); i++) {
		st.state = 'downloading';
		st.progress = 'downloading ' + (i + 1) + '/' + length(urls);
		save_status(st);
		remove_file(archive);
		let r = run([curl, '-fsSL', '--connect-timeout', '10', '--max-time', '240',
			'--retry', '2', '--retry-delay', '1', '--max-filesize', '67108864',
			'-o', archive, '' + urls[i]]);
		if (r.code == 0) {
			let stt = stat(archive);
			if (stt != null && stt.size != null && int(stt.size) > 0) { downloaded = true; break; }
			lastErr = 'downloaded archive is empty';
		} else {
			lastErr = 'download failed (curl exit ' + r.code + ')';
		}
	}
	if (!downloaded) fail(st, 'all download URLs failed: ' + lastErr, tmpdir);

	st.state = 'verifying';
	st.progress = 'extracting';
	save_status(st);
	let uz = run([unzip, '-o', '-q', archive, '-d', extdir, 'mosdns']);
	if (uz.code != 0) fail(st, 'failed to extract mosdns from archive (unzip exit ' + uz.code + ')', tmpdir);
	let candidate = extdir + '/mosdns';
	let cst = null;
	try { cst = stat(candidate); } catch (e) {}
	if (cst == null || cst.type != 'file') fail(st, 'archive does not contain a mosdns binary', tmpdir);

	let elfErr = check_elf(candidate, arch);
	if (elfErr != null) fail(st, elfErr, tmpdir);
	st.progress = 'checking candidate version';
	save_status(st);
	if (chmod(candidate, 0o755) != true) fail(st, 'failed to mark candidate executable', tmpdir);
	let vr = run([candidate, 'version']);
	let cv = lib.normalize_core_version(vr.output == '' ? '' : vr.output);
	if (vr.code != 0 || cv == null) fail(st, 'candidate mosdns cannot report its version', tmpdir);
	if (cv != target) fail(st, 'candidate version ' + cv + ' does not match expected ' + target, tmpdir);

	// Backup and install with same-directory rename for atomic replacement.
	st.state = 'installing';
	st.progress = 'backing up current binary';
	save_status(st);
	if (mkdir(CORE_BACKUP_DIR) != true) {
		let bs = null;
		try { bs = stat(CORE_BACKUP_DIR); } catch (e) {}
		if (bs == null || bs.type != 'directory') fail(st, 'failed to create backup directory', tmpdir);
	}
	// Only one pre-upgrade backup is kept; old core files are never retained after success.
	cleanup_core_backups();
	let oldPid = self_pid();
	let backup = CORE_BACKUP_DIR + '/core-before-upgrade.bin';
	let bkr = run([cp, '-p', MOSDNS_BIN, backup]);
	if (bkr.code != 0) fail(st, 'failed to back up current mosdns binary', tmpdir);
	st.backup = backup;
	save_status(st);

	// Same directory as the target binary so rename() is atomic.
	let newPath = MOSDNS_BIN + '.new-' + oldPid + '-' + time();
	let inr = run([cp, candidate, newPath]);
	if (inr.code != 0) { remove_file(backup); st.backup = ''; fail(st, 'failed to copy the new binary into /usr/bin', tmpdir); }
	if (chmod(newPath, 0o755) != true) {
		remove_file(newPath);
		remove_file(backup); st.backup = '';
		fail(st, 'failed to set permissions on the new binary', tmpdir);
	}
	if (rename(newPath, MOSDNS_BIN) != true) {
		remove_file(newPath);
		remove_file(backup); st.backup = '';
		fail(st, 'failed to replace /usr/bin/mosdns', tmpdir);
	}

	st.state = 'restarting';
	st.progress = 'restarting mosdns';
	save_status(st);
	let rr = run([INIT_SCRIPT, 'restart']);
	let running = false;
	if (rr.code == 0) {
		for (let i = 0; i < 6; i++) {
			sleep(500);
			if (mosdns_running()) { running = true; break; }
		}
	}
	if (!running) {
		// Roll back to the saved binary and restart the previous version.
		let rb = run([cp, '-p', backup, newPath]);
		let ro = rb.code == 0 && rename(newPath, MOSDNS_BIN) == true;
		if (ro) {
			chmod(MOSDNS_BIN, 0o755); run([INIT_SCRIPT, 'restart']);
			remove_file(backup); st.backup = '';
		}
		st.rolled_back = ro;
		fail(st, ro ? 'new core failed to start; restored the previous version' : 'new core failed to start and rollback failed', tmpdir);
	}

	// Upgrade succeeded: remove the old core copy as requested.
	remove_file(backup);
	st.backup = '';
	st.state = 'done';
	st.progress = 'installed';
	st.finished_at = time();
	st.pid = 0;
	save_status(st);
	cleanup_tmp(tmpdir);
	release_job();
	exit(0);
}

main();
