'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// mosdns overview dashboard / mosdns 概览面板
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callStatus = rpc.declare({ object: 'mosdns', method: 'status', expect: {} });
var callListeners = rpc.declare({ object: 'mosdns', method: 'listener_list', expect: {} });
var callAction = rpc.declare({ object: 'mosdns', method: 'service_action', params: ['action'], expect: {} });
var callAutostart = rpc.declare({ object: 'mosdns', method: 'service_autostart', params: ['enabled'], expect: {} });
var callValidate = rpc.declare({ object: 'mosdns', method: 'config_validate', expect: {} });
var callCacheFlush = rpc.declare({ object: 'mosdns', method: 'cache_flush', expect: {} });
var callDnsQuery = rpc.declare({ object: 'mosdns', method: 'dns_query', params: ['name', 'server', 'port', 'protocol', 'type', 'timeout'], expect: {} });

function card(value, label) {
	return E('div', { 'class': 'mos-card' }, [
		E('div', { 'class': 'v' }, value == null || value === '' ? '—' : value),
		E('div', { 'class': 'l' }, label)
	]);
}

return view.extend({
	load: function() {
		return Promise.all([
			callStatus().catch(function(e) { return { ok: false, error: common.errMsg(e) }; }),
			callListeners().catch(function(e) { return { ok: false, error: common.errMsg(e) }; })
		]);
	},

	render: function(data) {
		common.loadCss();
		var page = E('div', { 'class': 'mos-wrap' });
		var dashboard = E('div');
		var serviceBox = E('div');
		var listenersBox = E('div');
		var healthBox = E('div');
		var conflictBox = E('div');
		var queryResult = common.preBlock('', 'mos-log');

		function renderService(st) {
			while (serviceBox.firstChild) serviceBox.removeChild(serviceBox.firstChild);
			var svc = (st && st.service) || {};
			var cfg = (st && st.config) || {};
			serviceBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
				common.badge(!!svc.running, _('Running'), _('Stopped')),
				E('span', {}, _('PID: %s').format(svc.pid == null ? '—' : svc.pid)),
				E('span', {}, _('Uptime: %s').format(common.fmtUptime(svc.uptime_seconds))),
				E('span', {}, _('Memory: %s').format(svc.memory_kb == null ? '—' : (Math.round(svc.memory_kb / 1024) + ' MiB'))),
				E('span', {}, _('Autostart: %s').format(svc.enabled ? _('Enabled') : _('Disabled')))
			]));
			serviceBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
				common.button(_('Start'), 'cbi-button-apply', function() { doAction('start'); }),
				common.button(_('Stop'), 'cbi-button-reset', function() { doAction('stop'); }),
				common.button(_('Restart'), 'cbi-button-apply', function() { doAction('restart'); }),
				common.button(_('Reload'), 'cbi-button-neutral', function() { doAction('reload'); }),
				common.button(svc.enabled ? _('Disable autostart') : _('Enable autostart'), 'cbi-button-neutral', function() {
					common.run(callAutostart(!svc.enabled), _('Autostart updated')).then(function(r) { if (r) refresh(); });
				}),
				common.button(_('Validate configuration'), 'cbi-button-neutral', function() {
					callValidate().then(function(r) {
						if (r == null) return;
						if (r.ok) common.notify(_('Configuration is valid'), 'info');
						else common.notify(_('Validation failed: %s').format((r.errors || []).join('; ')), 'error');
					}).catch(common.notifyError);
				})
			]));
			if (cfg.valid === false) {
				serviceBox.appendChild(E('div', { 'class': 'mos-err' }, _('Configuration error: %s').format((cfg.errors || []).join('; '))));
			}
			if (cfg.warnings && cfg.warnings.length) {
				serviceBox.appendChild(E('div', { 'class': 'mos-warn' }, _('Warnings: %s').format(cfg.warnings.join('; '))));
			}
		}

		function doAction(action) {
			var msg = _('Perform service action "%s"? Active DNS queries may be interrupted.').format(action);
			if (!window.confirm(msg)) return;
			common.run(callAction(action), _('Service action "%s" completed').format(action)).then(function(r) { if (r) refresh(); });
		}

		function renderListeners(list) {
			while (listenersBox.firstChild) listenersBox.removeChild(listenersBox.firstChild);
			var arr = (list && list.listeners) || [];
			listenersBox.appendChild(E('h3', {}, _('Listeners')));
			if (!arr.length) {
				listenersBox.appendChild(E('p', { 'class': 'mos-hint' }, _('No listener configured.')));
				return;
			}
			var wrap = E('div', { 'class': 'mos-table-wrap' });
			var t = E('table', { 'class': 'mos-table' });
			t.appendChild(E('tr', {}, [
				E('th', {}, _('Name')), E('th', {}, _('Protocol')), E('th', {}, _('Listen')), E('th', {}, _('Port')),
				E('th', {}, _('Entry')), E('th', {}, _('Status'))
			]));
			arr.forEach(function(l) {
				t.appendChild(E('tr', {}, [
					E('td', {}, l.name || ''),
					E('td', {}, (l.protocol || '').toUpperCase()),
					E('td', {}, l.listen || ''),
					E('td', {}, l.port == null ? '' : String(l.port)),
					E('td', {}, l.entry || ''),
					E('td', {}, common.badge(l.enabled !== false))
				]));
			});
			wrap.appendChild(t);
			listenersBox.appendChild(wrap);
		}

		function renderHealth(st) {
			while (healthBox.firstChild) healthBox.removeChild(healthBox.firstChild);
			var m = st && st.metrics;
			var err = st && st.metrics_error;
			healthBox.appendChild(E('h3', {}, _('Upstream health')));
			if (!m) {
				healthBox.appendChild(E('div', { 'class': 'mos-warn' }, _('Metrics unavailable: %s').format(err || _('unknown'))));
				healthBox.appendChild(common.button(_('Retry'), 'cbi-button-neutral', refresh));
				return;
			}
			var ups = m.upstream_list || [];
			if (!ups.length) {
				healthBox.appendChild(E('p', { 'class': 'mos-hint' }, _('No upstream metrics yet. Send a DNS query first.')));
				return;
			}
			var wrap = E('div', { 'class': 'mos-table-wrap' });
			var t = E('table', { 'class': 'mos-table' });
			t.appendChild(E('tr', {}, [
				E('th', {}, _('Group')), E('th', {}, _('Upstream')), E('th', {}, _('Queries')), E('th', {}, _('Errors')),
				E('th', {}, _('Avg latency'))
			]));
			ups.forEach(function(u) {
				t.appendChild(E('tr', {}, [
					E('td', {}, u.group || ''),
					E('td', {}, u.upstream || ''),
					E('td', {}, String(u.query_total == null ? 0 : u.query_total)),
					E('td', {}, String(u.err_total == null ? 0 : u.err_total)),
					E('td', {}, common.fmtMs(u.avg_latency_ms))
				]));
			});
			wrap.appendChild(t);
			healthBox.appendChild(wrap);
		}

		function renderDashboard(st) {
			while (dashboard.firstChild) dashboard.removeChild(dashboard.firstChild);
			var svc = (st && st.service) || {};
			var m = st && st.metrics;
			var cfg = (st && st.config) || {};
			var summ = (cfg && cfg.summary) || {};
			var ver = (st && st.version) || {};
			dashboard.appendChild(E('div', { 'class': 'mos-grid' }, [
				card(common.badge(!!svc.running, _('Running'), _('Stopped')), _('Service')),
				card(ver.mosdns || '—', _('mosdns version')),
				card(common.fmtUptime(svc.uptime_seconds), _('Uptime')),
				card(svc.pid == null ? '—' : svc.pid, _('PID')),
				card(m && m.total_queries != null ? m.total_queries : '—', _('Queries total')),
				card(m && m.qps != null ? Number(m.qps).toFixed(2) : '—', _('QPS')),
				card(m && m.cache ? common.fmtPercent(m.cache.hit_rate) : '—', _('Cache hit rate')),
				card(m && m.cache ? m.cache.size_current : '—', _('Cache entries')),
				card(m ? common.fmtMs(m.avg_latency_ms) : '—', _('Avg latency'))
			]));
			if (cfg && cfg.valid === false) {
				dashboard.appendChild(E('div', { 'class': 'mos-err' }, _('Configuration error: %s').format((cfg.errors || []).join('; '))));
			} else {
				dashboard.appendChild(E('div', { 'class': 'mos-ok' }, _('Configuration valid · %s listeners, %s upstream groups, %s rule sets, %s steps').format(
					summ.listeners == null ? 0 : summ.listeners,
					summ.upstreams == null ? 0 : summ.upstreams,
					summ.sets == null ? 0 : summ.sets,
					summ.steps == null ? 0 : summ.steps
				)));
			}
			dashboard.appendChild(E('p', { 'class': 'mos-hint' }, _('API listen: %s · Log file: %s · Cache: %s').format(
				summ.api_listen || '—', summ.log_file || '—', summ.cache && summ.cache.enabled ? _('enabled') : _('disabled'))));
		}

		function renderConflict(st) {
			while (conflictBox.firstChild) conflictBox.removeChild(conflictBox.firstChild);
			var d = st && st.dnsmasq;
			if (d && d.conflict) {
				conflictBox.appendChild(E('div', { 'class': 'mos-warn' }, [
					_('Port conflict: dnsmasq and mosdns both listen on port %s.').format((d.ports || []).join(', ')),
					E('br'),
					_('This plugin does not modify dnsmasq. Change the mosdns listener or dnsmasq port manually.')
				]));
			}
		}

		function refresh() {
			return callStatus().then(function(st) {
				renderDashboard(st);
				renderService(st);
				renderHealth(st);
				renderConflict(st);
			}).catch(function() {});
		}

		page.appendChild(E('h2', {}, _('mosdns Overview')));
		page.appendChild(dashboard);
		page.appendChild(serviceBox);
		page.appendChild(conflictBox);
		page.appendChild(listenersBox);
		page.appendChild(healthBox);

		// Cache controls / 缓存操作
		page.appendChild(E('div', { 'class': 'mos-section' }, [
			E('h3', {}, _('Cache')),
			E('div', { 'class': 'mos-toolbar' }, [
				common.button(_('Flush cache'), 'cbi-button-reset', function() {
					if (!window.confirm(_('Flush the mosdns cache now?'))) return;
					common.run(callCacheFlush(), _('Cache flushed')).then(function(r) { if (r) refresh(); });
				})
			])
		]));

		// Quick DNS query test / 快速 DNS 查询测试
		var qName = common.textInput('mos-q-name', 'example.com');
		var qServer = common.textInput('mos-q-server', '127.0.0.1');
		var qPort = common.numberInput('mos-q-port', '5335', { 'min': '1', 'max': '65535' });
		var qProto = common.selectInput('mos-q-proto', [{ value: 'udp' }, { value: 'tcp' }], 'udp');
		var qType = common.selectInput('mos-q-type', ['A', 'AAAA', 'NS', 'CNAME', 'SOA', 'MX', 'TXT', 'SRV', 'PTR', 'HTTPS'].map(function(x) { return { value: x }; }), 'A');
		page.appendChild(E('div', { 'class': 'mos-section' }, [
			E('h3', {}, _('DNS query test')),
			E('div', { 'class': 'mos-toolbar mos-inline' }, [
				common.fieldRow(_('Domain'), qName),
				common.fieldRow(_('Server'), qServer),
				common.fieldRow(_('Port'), qPort),
				common.fieldRow(_('Protocol'), qProto),
				common.fieldRow(_('Type'), qType),
				common.button(_('Query'), 'cbi-button-apply', function() {
					queryResult.textContent = _('Querying...');
					callDnsQuery(qName.value.trim(), qServer.value.trim(), parseInt(qPort.value, 10) || 0, qProto.value, qType.value, 3000).then(function(r) {
						queryResult.textContent = JSON.stringify(r, null, 2);
					}).catch(function(e) {
						queryResult.textContent = _('Query failed: %s').format(common.errMsg(e));
					});
				})
			]),
			queryResult
		]));

		var initial = data && data[0] || {};
		renderDashboard(initial);
		renderService(initial);
		renderHealth(initial);
		renderConflict(initial);
		renderListeners(data && data[1] || {});

		L.Poll.add(function() {
			return callStatus().then(function(st) {
				renderDashboard(st);
				renderService(st);
				renderHealth(st);
				renderConflict(st);
				return callListeners().then(renderListeners).catch(function() {});
			}).catch(function() {});
		}, 5);

		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
