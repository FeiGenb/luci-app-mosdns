'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// General mosdns configuration / mosdns 常规设置
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callConfigGet = rpc.declare({ object: 'mosdns', method: 'config_get', expect: {} });
var callConfigUpdate = rpc.declare({ object: 'mosdns', method: 'config_update', params: ['section', 'options', 'apply'], expect: {} });
var callConfigApply = rpc.declare({ object: 'mosdns', method: 'config_apply', params: ['restart'], expect: {} });
var callConfigYaml = rpc.declare({ object: 'mosdns', method: 'config_yaml', expect: {} });
var callBackups = rpc.declare({ object: 'mosdns', method: 'backups_list', expect: {} });
var callRollback = rpc.declare({ object: 'mosdns', method: 'config_rollback', params: ['backup'], expect: {} });
var callValidate = rpc.declare({ object: 'mosdns', method: 'config_validate', expect: {} });
var callMcpStatus = rpc.declare({ object: 'mosdns', method: 'mcp_status', expect: {} });
var callMcpSetEnabled = rpc.declare({ object: 'mosdns', method: 'mcp_set_enabled', params: ['enabled'], expect: {} });
var callCoreStatus = rpc.declare({ object: 'mosdns', method: 'core_status', expect: {} });
var callCoreCheck = rpc.declare({ object: 'mosdns', method: 'core_check', expect: {} });
var callCoreUpdate = rpc.declare({ object: 'mosdns', method: 'core_update', expect: {} });
var callCoreConfigUpdate = rpc.declare({ object: 'mosdns', method: 'core_config_update', params: ['version_url', 'update_urls'], expect: {} });

function sval(sec, key, def) {
	if (!sec || sec[key] == null) return def == null ? '' : def;
	return sec[key];
}
function bval(sec, key, def) {
	if (!sec || sec[key] == null) return !!def;
	var v = sec[key];
	if (v === false || v === '0' || v === 0) return false;
	if (v === true || v === '1' || v === 1) return true;
	return !!def;
}
function lines(arr) {
	if (arr == null) return '';
	if (typeof arr === 'string') return arr;
	return arr.join('\n');
}
function splitLines(v) {
	return (v || '').split('\n').map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; });
}
function sectionName(cfg, type, fallback) {
	for (var k in cfg) {
		if (k.charAt(0) !== '.' && cfg[k] && cfg[k]['.type'] === type) return k;
	}
	return fallback;
}

return view.extend({
	load: function() {
		return Promise.all([
			callConfigGet(),
			callBackups().catch(function() { return { yaml_backups: [], uci_backups: [] }; }),
			callMcpStatus().catch(function() { return { ok: false, enabled: false, framework: {}, deployed: {} }; }),
			callCoreStatus().catch(function() { return null; })
		]);
	},

	render: function(data) {
		common.loadCss();
		var cfgResp = data[0] || {};
		var cfg = cfgResp.config || {};
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('mosdns Configuration')));
		if (cfgResp.errors && cfgResp.errors.length) page.appendChild(E('div', { 'class': 'mos-err' }, cfgResp.errors.join('; ')));
		if (cfgResp.warnings && cfgResp.warnings.length) page.appendChild(E('div', { 'class': 'mos-warn' }, cfgResp.warnings.join('; ')));
		if (!cfgResp.yaml_deployed) page.appendChild(E('div', { 'class': 'mos-warn' }, _('The deployed YAML differs from the current UCI configuration. Apply to synchronize.')));

		var main = cfg[sectionName(cfg, 'main', 'main')];
		var cache = cfg[sectionName(cfg, 'cache', 'cache')];
		var ecs = cfg[sectionName(cfg, 'ecs', 'ecs')];
		var hosts = cfg[sectionName(cfg, 'hosts', 'hosts')];
		var geo = cfg[sectionName(cfg, 'geo', 'geo')];
		var mcpStatus = data[2] || { ok: false, enabled: false, framework: {}, deployed: {} };
		var mcpInitial = !!mcpStatus.enabled;
		var core = cfg[sectionName(cfg, 'core', 'core')] || {};
		var coreDefaults = cfgResp.core_defaults || {};
		var coreInitialStatus = data[3] || null;

		// Main / 主配置
		var mainBox = E('div', { 'class': 'mos-section' });
		mainBox.appendChild(E('h3', {}, _('Main')));
		var fLogLevel = common.selectInput('mos-log-level', ['debug', 'info', 'warn', 'error'].map(function(x) { return { value: x }; }), sval(main, 'log_level', 'info'));
		var fLogFile = common.textInput('mos-log-file', sval(main, 'log_file', '/tmp/mosdns.log'));
		var fLogProd = common.checkbox('mos-log-prod', bval(main, 'log_production', false), _('Production mode (JSON logs)'));
		var fApi = common.textInput('mos-api-listen', sval(main, 'api_listen', '127.0.0.1:9091'));
		var fQueryLog = common.checkbox('mos-query-log', bval(main, 'query_log', true), _('Include query summary in logs'));
		[common.fieldRow(_('Log level'), fLogLevel), common.fieldRow(_('Log file'), fLogFile), common.fieldRow(_('Production mode'), fLogProd),
		 common.fieldRow(_('API/metrics listen'), fApi), common.fieldRow(_('Query log'), fQueryLog)].forEach(function(n) { mainBox.appendChild(n); });

		// Cache / 缓存
		var cacheBox = E('div', { 'class': 'mos-section' });
		cacheBox.appendChild(E('h3', {}, _('Cache and TTL')));
		var fCacheEnabled = common.checkbox('mos-cache-enabled', bval(cache, 'enabled', true));
		var fCacheSize = common.numberInput('mos-cache-size', sval(cache, 'size', '4096'), { 'min': '0' });
		var fLazy = common.numberInput('mos-lazy-ttl', sval(cache, 'lazy_cache_ttl', '0'), { 'min': '0' });
		var fDumpFile = common.textInput('mos-dump-file', sval(cache, 'dump_file', ''));
		var fDumpInterval = common.numberInput('mos-dump-interval', sval(cache, 'dump_interval', '600'), { 'min': '0' });
		var fTtlMode = common.selectInput('mos-ttl-mode', [
			{ value: 'off', label: _('Off') }, { value: 'fix', label: _('Fixed TTL') }, { value: 'range', label: _('Clamp range') }
		], sval(cache, 'ttl_mode', 'off'));
		var fTtlFix = common.numberInput('mos-ttl-fix', sval(cache, 'ttl_fix', '600'), { 'min': '0' });
		var fTtlMin = common.numberInput('mos-ttl-min', sval(cache, 'ttl_min', '300'), { 'min': '0' });
		var fTtlMax = common.numberInput('mos-ttl-max', sval(cache, 'ttl_max', '3600'), { 'min': '0' });
		[common.fieldRow(_('Enable cache'), fCacheEnabled), common.fieldRow(_('Cache size'), fCacheSize),
		 common.fieldRow(_('Lazy cache TTL (s)'), fLazy), common.fieldRow(_('Dump file (optional)'), fDumpFile),
		 common.fieldRow(_('Dump interval (s)'), fDumpInterval), common.fieldRow(_('TTL mode'), fTtlMode),
		 common.fieldRow(_('Fixed TTL'), fTtlFix), common.fieldRow(_('Min TTL'), fTtlMin), common.fieldRow(_('Max TTL'), fTtlMax)
		].forEach(function(n) { cacheBox.appendChild(n); });

		// ECS / EDNS Client Subnet
		var ecsBox = E('div', { 'class': 'mos-section' });
		ecsBox.appendChild(E('h3', {}, _('ECS')));
		var fEcsEnabled = common.checkbox('mos-ecs-enabled', bval(ecs, 'enabled', false));
		var fEcsForward = common.checkbox('mos-ecs-forward', bval(ecs, 'forward', false), _('Forward existing ECS'));
		var fEcsSend = common.checkbox('mos-ecs-send', bval(ecs, 'send', false), _('Send ECS'));
		var fEcsPreset = common.textInput('mos-ecs-preset', sval(ecs, 'preset', ''));
		var fMask4 = common.numberInput('mos-mask4', sval(ecs, 'mask4', '24'), { 'min': '0', 'max': '32' });
		var fMask6 = common.numberInput('mos-mask6', sval(ecs, 'mask6', '48'), { 'min': '0', 'max': '128' });
		[common.fieldRow(_('Enable ECS'), fEcsEnabled), common.fieldRow(_('Forward'), fEcsForward), common.fieldRow(_('Send'), fEcsSend),
		 common.fieldRow(_('Preset IP'), fEcsPreset), common.fieldRow(_('IPv4 mask'), fMask4), common.fieldRow(_('IPv6 mask'), fMask6)
		].forEach(function(n) { ecsBox.appendChild(n); });

		// Hosts / 本地 hosts
		var hostsBox = E('div', { 'class': 'mos-section' });
		hostsBox.appendChild(E('h3', {}, _('Hosts')));
		var fHostsEnabled = common.checkbox('mos-hosts-enabled', bval(hosts, 'enabled', true));
		var fHostsEntries = common.textarea('mos-hosts-entries', lines(sval(hosts, 'entries', [])), { 'rows': '4', 'placeholder': '1.2.3.4 example.com' });
		var fHostsFiles = common.textarea('mos-hosts-files', lines(sval(hosts, 'files', [])), { 'rows': '3', 'placeholder': '/etc/mosdns/hosts.txt' });
		[common.fieldRow(_('Enable hosts'), fHostsEnabled),
		 common.fieldRow(_('Entries (one per line)'), fHostsEntries),
		 common.fieldRow(_('Files (one path per line)'), fHostsFiles)
		].forEach(function(n) { hostsBox.appendChild(n); });

		// Geo settings / geo 设置
		var geoBox = E('div', { 'class': 'mos-section' });
		geoBox.appendChild(E('h3', {}, _('Geo data')));
		var fGeoEnabled = common.checkbox('mos-geo-enabled', bval(geo, 'enabled', true));
		var fGeoUrl = common.textInput('mos-geo-url', sval(geo, 'geosite_url', ''), { 'placeholder': 'https://...' });
		var fGeoIpUrl = common.textInput('mos-geoip-url', sval(geo, 'geoip_url', ''), { 'placeholder': 'https://...' });
		[common.fieldRow(_('Enable geo'), fGeoEnabled), common.fieldRow(_('Geosite URL'), fGeoUrl), common.fieldRow(_('Geoip URL'), fGeoIpUrl)
		].forEach(function(n) { geoBox.appendChild(n); });

		// Core update / 核心升级（打开页面时异步检测在线版本，失败静默）
		var coreBox = E('div', { 'class': 'mos-section' });
		coreBox.appendChild(E('h3', {}, _('Core update')));
		var coreVersionBox = E('div', { 'class': 'mos-hidden' });
		var coreJobBox = E('div', { 'class': 'mos-hint mos-hidden' });
		var coreLastCheck = null;
		var coreUpdateBtn = common.button(_('Update core version'), 'cbi-button-apply', null);
		coreUpdateBtn.disabled = true;
		var coreInitialUrls = (core.update_urls && core.update_urls.length) ? lines(core.update_urls) : lines(coreDefaults.update_urls || []);
		var fCoreVersionUrl = common.textInput('mos-core-version-url', sval(core, 'version_url', coreDefaults.version_url || ''), { 'placeholder': 'https://github.com/IrineSistiana/mosdns/releases/latest' });
		var fCoreUrls = common.textarea('mos-core-update-urls', coreInitialUrls, { 'rows': '3', 'placeholder': 'https://.../mosdns-linux-${arch}.zip' });
		coreBox.appendChild(E('div', { 'class': 'mos-hint' }, _('Opens the page and checks the latest mosdns version in the background; failures stay silent. URL placeholders: ${arch}, ${Arch}, ${version}, ${latest_ver}.')));
		coreBox.appendChild(coreVersionBox);
		coreBox.appendChild(coreJobBox);
		coreBox.appendChild(common.fieldRow(_('Version check URL'), fCoreVersionUrl));
		coreBox.appendChild(common.fieldRow(_('Core download URLs (one per line)'), fCoreUrls));

		function coreStateText(st) {
			var map = {
				starting: _('Starting'), downloading: _('Downloading'), verifying: _('Verifying'),
				installing: _('Installing'), restarting: _('Restarting mosdns'), done: _('Completed'), failed: _('Failed')
			};
			return map[st.state] || st.state || '';
		}
		function renderCoreJob(st, silent) {
			if (!st || !st.state || st.state === 'idle') {
				coreJobBox.classList.add('mos-hidden');
				coreUpdateBtn.disabled = !(coreLastCheck && coreLastCheck.update_available);
				return;
			}
			coreJobBox.classList.remove('mos-hidden');
			var txt = _('Core update status') + ': ' + coreStateText(st) + (st.progress ? ' (' + st.progress + ')' : '');
			if (st.state === 'done' && st.target) txt += ' - ' + st.target;
			coreJobBox.textContent = txt + (st.error ? ' - ' + st.error : '');
			coreJobBox.className = st.state === 'failed' ? 'mos-err' : (st.state === 'done' ? 'mos-ok' : 'mos-hint');
			coreUpdateBtn.disabled = !!st.running || !(coreLastCheck && coreLastCheck.update_available);
			if (!silent && st.state === 'done') common.notify(_('mosdns core updated'), 'info');
			if (!silent && st.state === 'failed') common.notify(_('Core update failed: %s').format(st.error || ''), 'error');
		}
		function renderCoreCheck(r) {
			if (!r || r.ok === false) return;
			coreLastCheck = r;
			while (coreVersionBox.firstChild) coreVersionBox.removeChild(coreVersionBox.firstChild);
			coreVersionBox.classList.remove('mos-hidden');
			coreVersionBox.appendChild(E('div', { 'class': 'mos-hint' },
				_('Local core version: %s; online version: %s').format(r.local || '—', r.online || '—')));
			if (r.update_available) {
				coreVersionBox.appendChild(E('div', { 'class': 'mos-warn' }, _('A newer mosdns core is available.')));
				coreVersionBox.appendChild(coreUpdateBtn);
			} else {
				coreVersionBox.appendChild(E('div', { 'class': 'mos-ok' }, _('The mosdns core is up to date.')));
			}
			coreUpdateBtn.disabled = !r.update_available;
		}
		function refreshCoreCheck() {
			return callCoreCheck().then(function(r) { renderCoreCheck(r); }).catch(function() {});
		}
		coreUpdateBtn.addEventListener('click', function() {
			if (!window.confirm(_('Update the mosdns core? The current binary is backed up, and the service restarts if the new binary fails to start.'))) return;
			coreUpdateBtn.disabled = true;
			callCoreUpdate().then(function(r) {
				if (!r || r.ok === false) {
					coreUpdateBtn.disabled = false;
					common.notify(_('Core update failed: %s').format((r && r.error) || ''), 'error');
					return;
				}
				if (r.up_to_date) {
					common.notify(_('The mosdns core is up to date'), 'info');
					refreshCoreCheck();
					return;
				}
				common.notify(_('Core update started'), 'info');
				renderCoreJob(r.status || { state: 'starting' }, true);
			}).catch(function(e) {
				coreUpdateBtn.disabled = false;
				common.notifyError(e);
			});
		});
		var lastCoreState = coreInitialStatus && coreInitialStatus.state ? coreInitialStatus.state : 'idle';
		renderCoreJob(coreInitialStatus, true);
		refreshCoreCheck();
		// Poll the background core update state on the page.
		L.Poll.add(function() {
			return callCoreStatus().then(function(st) {
				if (!st || st.ok === false) return;
				var changed = (st.state && st.state !== lastCoreState);
				lastCoreState = st.state || 'idle';
				renderCoreJob(st, !changed);
				if (changed && st.state === 'done') refreshCoreCheck();
			}).catch(function() {});
		}, 3);

		// Optional MCP integration / 可选 MCP 集成（仅当 MCP 运行时实际安装时显示开关）
		var mcpSlot = E('div', { 'class': 'mos-mcp-slot' });
		var mcpBox = E('div', { 'class': 'mos-section' });
		mcpBox.appendChild(E('h3', {}, _('MCP integration (optional)')));
		var fMcpEnabled = common.checkbox('mos-mcp-enabled', mcpInitial);
		var mcpStatusBox = E('div', { 'class': 'mos-mcp-status' });
		function mcpAvailable(st) {
			return !!(st && st.framework && st.framework.available);
		}
		function renderMcpStatus(st) {
			mcpStatus = st || mcpStatus || {};
			while (mcpStatusBox.firstChild) mcpStatusBox.removeChild(mcpStatusBox.firstChild);
			var fw = mcpStatus.framework || {};
			var dep = mcpStatus.deployed || {};
			if (mcpStatus.enabled && mcpStatus.ready) {
				mcpStatusBox.appendChild(E('div', { 'class': 'mos-ok' }, _('MCP integration is enabled and the tool declaration/hints are deployed.')));
			} else if (mcpStatus.enabled) {
				mcpStatusBox.appendChild(E('div', { 'class': 'mos-warn' }, _('MCP integration is enabled but the deployed files are missing or out of date. Save again to redeploy.')));
			} else {
				mcpStatusBox.appendChild(E('div', { 'class': 'mos-warn' }, _('MCP integration is disabled (the tool declaration and hints are not active).')));
			}
			if (!fw.hints_dir) mcpStatusBox.appendChild(E('div', { 'class': 'mos-warn' }, _('MCP hints directory is missing; hints will not be deployed.')));
			if (dep.plugin) mcpStatusBox.appendChild(E('div', { 'class': 'mos-ok' }, _('MCP tool declaration is present in /usr/share/mcp/plugins.')));
		}
		mcpBox.appendChild(E('div', { 'class': 'mos-hint' }, _('Deploy the mosdns MCP tool declaration and hints to /usr/share/mcp when enabled. Requires mcpd (mcp-hints-core is optional for shared hints/ACL); toggling does not restart mosdns.')));
		mcpBox.appendChild(common.fieldRow(_('Enable MCP integration'), fMcpEnabled));
		mcpBox.appendChild(mcpStatusBox);
		function syncMcpBox(st) {
			if (!st) return;
			mcpStatus = st;
			var avail = mcpAvailable(st);
			if (avail && !mcpBox.parentNode) {
				fMcpEnabled.checked = !!st.enabled;
				mcpSlot.appendChild(mcpBox);
			} else if (!avail && mcpBox.parentNode) {
				mcpSlot.removeChild(mcpBox);
			}
			if (avail) renderMcpStatus(st);
		}
		syncMcpBox(mcpStatus);
		// 轮询后端状态；MCP 包在页面打开后才安装/卸载时，开关随之出现或消失。
		// Poll backend status so the switch appears or disappears if MCP is installed/removed later.
		L.Poll.add(function() {
			return callMcpStatus().then(function(st) {
				if (!st || st.ok === false) return;
				syncMcpBox(st);
			}).catch(function() {});
		}, 5);

		page.appendChild(mainBox);
		page.appendChild(cacheBox);
		page.appendChild(ecsBox);
		page.appendChild(hostsBox);
		page.appendChild(geoBox);
		page.appendChild(coreBox);
		page.appendChild(mcpSlot);

		function collect() {
			return [
				[sectionName(cfg, 'main', 'main'), {
					log_level: fLogLevel.value, log_file: fLogFile.value.trim(), log_production: fLogProd.checked,
					api_listen: fApi.value.trim(), query_log: fQueryLog.checked
				}],
				[sectionName(cfg, 'cache', 'cache'), {
					enabled: fCacheEnabled.checked, size: fCacheSize.value.trim(), lazy_cache_ttl: fLazy.value.trim(),
					dump_file: fDumpFile.value.trim(), dump_interval: fDumpInterval.value.trim(), ttl_mode: fTtlMode.value,
					ttl_fix: fTtlFix.value.trim(), ttl_min: fTtlMin.value.trim(), ttl_max: fTtlMax.value.trim()
				}],
				[sectionName(cfg, 'ecs', 'ecs'), {
					enabled: fEcsEnabled.checked, forward: fEcsForward.checked, send: fEcsSend.checked,
					preset: fEcsPreset.value.trim(), mask4: fMask4.value.trim(), mask6: fMask6.value.trim()
				}],
				[sectionName(cfg, 'hosts', 'hosts'), {
					enabled: fHostsEnabled.checked, entries: splitLines(fHostsEntries.value), files: splitLines(fHostsFiles.value)
				}],
				[sectionName(cfg, 'geo', 'geo'), {
					enabled: fGeoEnabled.checked, geosite_url: fGeoUrl.value.trim(), geoip_url: fGeoIpUrl.value.trim()
				}]
			];
		}

		function saveAll(apply) {
			var updates = collect();
			var chain = Promise.resolve();
			updates.forEach(function(u) {
				chain = chain.then(function() {
					return callConfigUpdate(u[0], u[1], false).then(function(r) {
						if (r && r.ok === false) throw new Error(r.error || _('Save failed'));
						return r;
					});
				});
			});
			chain = chain.then(function() {
				return callCoreConfigUpdate(fCoreVersionUrl.value.trim(), splitLines(fCoreUrls.value)).then(function(r) {
					if (r && r.ok === false) throw new Error(r.error || _('Core settings save failed'));
					return r;
				});
			});
			return chain.then(function() {
				var needMcp = mcpAvailable(mcpStatus) && (fMcpEnabled.checked !== mcpInitial || (fMcpEnabled.checked && !mcpStatus.ready));
				if (!needMcp) return { ok: true };
				return callMcpSetEnabled(fMcpEnabled.checked).then(function(mr) {
					if (mr && mr.ok === false) throw new Error(mr.error || _('MCP setting update failed'));
					mcpInitial = fMcpEnabled.checked;
					syncMcpBox(mr && mr.mcp ? mr.mcp : mcpStatus);
					return mr || { ok: true };
				});
			}).then(function() {
				if (!apply) return { ok: true };
				return callConfigApply(true);
			}).then(function(r) {
				if (r && r.ok === false) common.notify(_('Apply failed: %s').format(r.error || ''), 'error');
				else common.notify(apply ? _('Saved and applied') : _('Saved (not applied)'), 'info');
				refreshCoreCheck();
				if (apply) setTimeout(common.reload, 800);
			}).catch(function(e) { common.notifyError(e); });
		}

		// Toolbar / 操作栏
		var toolbar = E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Save'), 'cbi-button-neutral', function() { saveAll(false); }),
			common.button(_('Save & Apply'), 'cbi-button-apply', function() {
				if (!window.confirm(_('Save configuration and restart mosdns? Active queries may be interrupted.'))) return;
				saveAll(true);
			}),
			common.button(_('Apply current UCI'), 'cbi-button-apply', function() {
				if (!window.confirm(_('Regenerate YAML from UCI and restart mosdns?'))) return;
				common.run(callConfigApply(true), _('Configuration applied')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			}),
			common.button(_('Reload'), 'cbi-button-neutral', function() {
				common.run(callConfigApply(false), _('Configuration reloaded')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			}),
			common.button(_('Validate'), 'cbi-button-neutral', function() {
				callValidate().then(function(r) {
					if (r.ok) common.notify(_('Configuration is valid'), 'info');
					else common.notify(_('Validation failed: %s').format((r.errors || []).join('; ')), 'error');
				}).catch(common.notifyError);
			})
		]);
		page.appendChild(E('div', { 'class': 'mos-footer' }, toolbar));

		// YAML preview / YAML 预览
		var yamlPre = common.preBlock('', 'mos-log mos-hidden');
		var yamlBtn = common.button(_('Preview YAML'), 'cbi-button-neutral', function() {
			if (!yamlPre.classList.contains('mos-hidden')) { yamlPre.classList.add('mos-hidden'); return; }
			callConfigYaml().then(function(r) {
				if (!r.ok) { common.notify(r.error || _('YAML preview failed'), 'error'); return; }
				yamlPre.textContent = r.yaml || '';
				yamlPre.classList.remove('mos-hidden');
			}).catch(common.notifyError);
		});
		page.appendChild(E('div', { 'class': 'mos-section' }, [E('h3', {}, _('Effective YAML')), yamlBtn, yamlPre]));

		// Backups and rollback / 备份与回滚
		var bkBox = E('div', { 'class': 'mos-section' });
		bkBox.appendChild(E('h3', {}, _('Backups and rollback')));
		var bkSelect = common.selectInput('mos-rollback-select', [], '');
		function renderBackups(resp) {
			var arr = (resp && resp.yaml_backups) || [];
			while (bkSelect.firstChild) bkSelect.removeChild(bkSelect.firstChild);
			if (!arr.length) bkSelect.appendChild(E('option', { 'value': '' }, _('No YAML backups')));
			arr.forEach(function(n) { bkSelect.appendChild(E('option', { 'value': n }, n)); });
		}
		bkBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			bkSelect,
			common.button(_('Rollback'), 'cbi-button-reset', function() {
				if (!window.confirm(_('Rollback mosdns to the selected backup? This restarts the service.'))) return;
				common.run(callRollback(bkSelect.value), _('Rollback completed')).then(function(r) { if (r) refreshBackups(); });
			}),
			common.button(_('Refresh backups'), 'cbi-button-neutral', function() { refreshBackups(); })
		]));
		function refreshBackups() {
			return callBackups().then(renderBackups).catch(common.notifyError);
		}
		renderBackups(data[1]);
		page.appendChild(bkBox);

		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
