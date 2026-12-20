'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Upstream groups and servers / 上游组与上游服务器
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callList = rpc.declare({ object: 'mosdns', method: 'upstream_list', expect: {} });
var callAdd = rpc.declare({ object: 'mosdns', method: 'upstream_add', params: ['name', 'options', 'servers', 'apply'], expect: {} });
var callUpdate = rpc.declare({ object: 'mosdns', method: 'upstream_update', params: ['name', 'options', 'apply'], expect: {} });
var callDelete = rpc.declare({ object: 'mosdns', method: 'upstream_delete', params: ['name', 'apply'], expect: {} });
var callSrvAdd = rpc.declare({ object: 'mosdns', method: 'upstream_server_add', params: ['name', 'options', 'apply'], expect: {} });
var callSrvUpdate = rpc.declare({ object: 'mosdns', method: 'upstream_server_update', params: ['name', 'options', 'apply'], expect: {} });
var callSrvDelete = rpc.declare({ object: 'mosdns', method: 'upstream_server_delete', params: ['name', 'apply'], expect: {} });
var callTest = rpc.declare({ object: 'mosdns', method: 'upstream_test', params: ['group', 'domain', 'timeout'], expect: {} });
var callApply = rpc.declare({ object: 'mosdns', method: 'config_apply', params: ['restart'], expect: {} });
var callReload = rpc.declare({ object: 'mosdns', method: 'config_apply', params: ['restart'], expect: {} });

function sval(o, k, d) { return (!o || o[k] == null) ? (d == null ? '' : d) : o[k]; }
function bval(o, k, d) { var v = o ? o[k] : null; if (v == null) return !!d; return !(v === false || v === '0' || v === 0 || v === 'false'); }

function openModal(title, fields, saveFn) {
	var body = E('div', { 'class': 'mos-modal-form' }, fields);
	ui.showModal(title, [
		body,
		E('div', { 'class': 'right mos-toolbar' }, [
			common.button(_('Cancel'), 'cbi-button-neutral', ui.hideModal),
			common.button(_('Save'), 'cbi-button-apply', function() {
				Promise.resolve().then(saveFn).then(function(r) {
					if (r && r.ok === false) { common.notify(r.error || _('Save failed'), 'error'); return; }
					ui.hideModal();
					common.notify(_('Saved; click Apply to take effect'), 'info');
					common.reload();
				}).catch(function(e) { common.notifyError(e); });
			})
		])
	]);
}

function groupOptions(g) {
	if (!g) return { enabled: true, description: '', concurrent: '3', socks5: '', so_mark: '', bind_to_device: '', bootstrap: '', bootstrap_version: '4' };
	return {
		enabled: bval(g, 'enabled', true), description: sval(g, 'description', ''), concurrent: sval(g, 'concurrent', '3'),
		socks5: sval(g, 'socks5', ''), so_mark: sval(g, 'so_mark', ''), bind_to_device: sval(g, 'bind_to_device', ''),
		bootstrap: sval(g, 'bootstrap', ''), bootstrap_version: sval(g, 'bootstrap_version', '4')
	};
}

function openGroupEditor(g, isNew) {
	var o = groupOptions(g);
	var fName = common.textInput('up-name', isNew ? '' : g.name, { 'disabled': isNew ? null : 'disabled' });
	var fDesc = common.textInput('up-desc', o.description);
	var fEnabled = common.checkbox('up-enabled', o.enabled);
	var fConc = common.numberInput('up-conc', o.concurrent, { 'min': '1', 'max': '64' });
	var fSocks = common.textInput('up-socks', o.socks5);
	var fMark = common.numberInput('up-mark', o.so_mark, { 'min': '0' });
	var fDev = common.textInput('up-dev', o.bind_to_device);
	var fBoot = common.textInput('up-boot', o.bootstrap);
	var fBootVer = common.selectInput('up-bootver', [{ value: '4' }, { value: '6' }], o.bootstrap_version);
	var fields = [
		common.fieldRow(_('Name (UCI section, cannot be changed later)'), fName),
		common.fieldRow(_('Description'), fDesc),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Concurrent queries'), fConc),
		common.fieldRow(_('SOCKS5 proxy (optional, host:port)'), fSocks),
		common.fieldRow(_('SO_MARK'), fMark),
		common.fieldRow(_('Bind to device'), fDev),
		common.fieldRow(_('Bootstrap DNS (optional)'), fBoot),
		common.fieldRow(_('Bootstrap IP version'), fBootVer)
	];
	openModal(isNew ? _('Add upstream group') : _('Edit upstream group: %s').format(g.name), fields, function() {
		var opts = {
			description: fDesc.value.trim(), enabled: fEnabled.checked, concurrent: fConc.value.trim(),
			socks5: fSocks.value.trim(), so_mark: fMark.value.trim(), bind_to_device: fDev.value.trim(),
			bootstrap: fBoot.value.trim(), bootstrap_version: fBootVer.value
		};
		if (isNew) {
			var name = fName.value.trim();
			if (!name) { common.notify(_('Name is required'), 'error'); return null; }
			return callAdd(name, opts, [], false);
		}
		// socks5 is redacted in list; only send it when the user typed a new value / 只回传用户改写的凭据
		if (sval(g, 'socks5', '') === '***' && opts.socks5 === '***') delete opts.socks5;
		return callUpdate(g.name, opts, false);
	});
}

function serverOptions(s) {
	var o = {
		group: s ? sval(s, 'group', '') : '', tag: s ? sval(s, 'tag', '') : '',
		addr: s ? sval(s, 'addr', '') : '', dial_addr: s ? sval(s, 'dial_addr', '') : '',
		enabled: s ? bval(s, 'enabled', true) : true,
		idle_timeout: s ? sval(s, 'idle_timeout', '30') : '30',
		enable_pipeline: s ? bval(s, 'enable_pipeline', false) : false,
		enable_http3: s ? bval(s, 'enable_http3', false) : false,
		insecure_skip_verify: s ? bval(s, 'insecure_skip_verify', false) : false,
		socks5: s ? sval(s, 'socks5', '') : '', so_mark: s ? sval(s, 'so_mark', '') : '',
		bind_to_device: s ? sval(s, 'bind_to_device', '') : '',
		bootstrap: s ? sval(s, 'bootstrap', '') : '', bootstrap_version: s ? sval(s, 'bootstrap_version', '4') : '4'
	};
	return o;
}

function openServerEditor(groups, s, isNew) {
	var o = serverOptions(s);
	var groupOpts = groups.map(function(g) { return { value: g.name }; });
	var fGroup = common.selectInput('srv-group', groupOpts, o.group || (groups[0] ? groups[0].name : ''));
	var fTag = common.textInput('srv-tag', o.tag, { 'placeholder': _('defaults to section name') });
	var fName = common.textInput('srv-name', isNew ? '' : s.name, { 'placeholder': _('auto generated if left empty') });
	var fAddr = common.textInput('srv-addr', o.addr, { 'placeholder': 'udp://223.5.5.5:53 or https://1.1.1.1/dns-query' });
	var fDial = common.textInput('srv-dial', o.dial_addr, { 'placeholder': _('optional dial address in bootstrap') });
	var fEnabled = common.checkbox('srv-enabled', o.enabled);
	var fIdle = common.numberInput('srv-idle', o.idle_timeout, { 'min': '0' });
	var fPipe = common.checkbox('srv-pipe', o.enable_pipeline);
	var fH3 = common.checkbox('srv-h3', o.enable_http3);
	var fInsecure = common.checkbox('srv-insecure', o.insecure_skip_verify);
	var fSocks = common.textInput('srv-socks', o.socks5);
	var fMark = common.numberInput('srv-mark', o.so_mark, { 'min': '0' });
	var fDev = common.textInput('srv-dev', o.bind_to_device);
	var fBoot = common.textInput('srv-boot', o.bootstrap);
	var fBootVer = common.selectInput('srv-bootver', [{ value: '4' }, { value: '6' }], o.bootstrap_version);
	var fields = [
		common.fieldRow(_('Group'), fGroup),
		common.fieldRow(_('Section name'), fName),
		common.fieldRow(_('Tag'), fTag),
		common.fieldRow(_('Address'), fAddr),
		common.fieldRow(_('Dial address'), fDial),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Idle timeout (s)'), fIdle),
		common.fieldRow(_('TCP/TLS pipeline'), fPipe),
		common.fieldRow(_('HTTP/3'), fH3),
		common.fieldRow(_('Skip TLS verification (unsafe)'), fInsecure),
		common.fieldRow(_('SOCKS5 proxy'), fSocks),
		common.fieldRow(_('SO_MARK'), fMark),
		common.fieldRow(_('Bind to device'), fDev),
		common.fieldRow(_('Bootstrap DNS'), fBoot),
		common.fieldRow(_('Bootstrap IP version'), fBootVer)
	];
	openModal(isNew ? _('Add upstream server') : _('Edit upstream server: %s').format(s.name), fields, function() {
		var opts = {
			group: fGroup.value, tag: fTag.value.trim(), addr: fAddr.value.trim(), dial_addr: fDial.value.trim(),
			enabled: fEnabled.checked, idle_timeout: fIdle.value.trim(), enable_pipeline: fPipe.checked,
			enable_http3: fH3.checked, insecure_skip_verify: fInsecure.checked,
			socks5: fSocks.value.trim(), so_mark: fMark.value.trim(), bind_to_device: fDev.value.trim(),
			bootstrap: fBoot.value.trim(), bootstrap_version: fBootVer.value
		};
		if (sval(s, 'socks5', '') === '***' && opts.socks5 === '***') delete opts.socks5;
		var name = fName.value.trim();
		if (isNew) return callSrvAdd(name || null, opts, false);
		return callSrvUpdate(s.name, opts, false);
	});
}

return view.extend({
	load: function() { return callList(); },

	render: function(data) {
		common.loadCss();
		var groups = (data && data.groups) || [];
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('Upstreams')));
		page.appendChild(E('p', { 'class': 'mos-hint' }, _('Changes are saved to UCI only. Use Apply to regenerate YAML and restart mosdns.')));
		page.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Add upstream group'), 'cbi-button-add', function() { openGroupEditor(null, true); }),
			common.button(_('Apply'), 'cbi-button-apply', function() {
				if (!window.confirm(_('Apply current configuration and restart mosdns?'))) return;
				common.run(callApply(true), _('Configuration applied')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			}),
			common.button(_('Reload'), 'cbi-button-neutral', function() {
				common.run(callReload(false), _('Configuration reloaded')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			})
		]));

		if (!groups.length) page.appendChild(E('div', { 'class': 'mos-empty' }, _('No upstream groups configured. Add one to get started.')));

		// Test panel / 测速面板
		var testBox = E('div', { 'class': 'mos-section' });
		testBox.appendChild(E('h3', {}, _('Connectivity test')));
		var fTestGroup = common.selectInput('test-group', [{ value: '', label: _('All groups') }].concat(groups.map(function(g) { return { value: g.name }; })), '');
		var fTestDomain = common.textInput('test-domain', 'example.com', { 'placeholder': 'example.com' });
		var fTestTimeout = common.numberInput('test-timeout', '3000', { 'min': '100', 'max': '30000' });
		var testOut = E('div', {});
		testBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			fTestGroup, fTestDomain, fTestTimeout,
			common.button(_('Test'), 'cbi-button-action', function() {
				testOut.textContent = _('Testing...');
				callTest(fTestGroup.value, fTestDomain.value.trim(), parseInt(fTestTimeout.value, 10) || 3000).then(function(r) {
					while (testOut.firstChild) testOut.removeChild(testOut.firstChild);
					if (!r || r.ok === false) { testOut.appendChild(E('div', { 'class': 'mos-err' }, (r && r.error) || _('Test failed'))); return; }
					if (!r.results || !r.results.length) { testOut.appendChild(E('div', { 'class': 'mos-empty' }, _('No upstream servers to test'))); return; }
					var rows = r.results.map(function(x) {
						return E('tr', {}, [
							E('td', {}, x.group || '—'), E('td', {}, x.tag || x.name || '—'), E('td', { 'class': 'mos-nowrap' }, x.addr || '—'),
							E('td', {}, common.badge(!!x.ok, _('OK'), _('Failed'))),
							E('td', {}, x.elapsed_ms != null ? common.fmtMs(x.elapsed_ms) : '—'),
							E('td', {}, x.ok ? (x.rcode != null ? ('rcode ' + x.rcode) : '—') : (x.error || '—'))
						]);
					});
					testOut.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
						E('thead', {}, E('tr', {}, [_('Group'), _('Tag'), _('Address'), _('Result'), _('Latency'), _('Detail')].map(function(t) { return E('th', {}, t); }))),
						E('tbody', {}, rows)
					])));
				}).catch(function(e) { while (testOut.firstChild) testOut.removeChild(testOut.firstChild); testOut.appendChild(E('div', { 'class': 'mos-err' }, common.errMsg(e))); });
			})
		], []));
		testBox.appendChild(E('div', { 'class': 'mos-hint' }, _('UDP/TCP servers are tested with a real DNS query; DoT/DoH with a TCP/TLS probe; DoQ and HTTP/3 servers are skipped.')));
		testBox.appendChild(testOut);
		page.appendChild(testBox);

		groups.forEach(function(g) {
			var card = E('div', { 'class': 'mos-section' });
			var head = E('div', { 'class': 'mos-toolbar' }, [
				E('h3', {}, g.name + ' '),
				common.badge(bval(g, 'enabled', true), _('Enabled'), _('Disabled')),
				E('span', { 'class': 'mos-spacer' }),
				common.button(_('Test group'), 'cbi-button-action', function() {
					common.notify(_('Testing group %s...').format(g.name), 'info');
					callTest(g.name, 'example.com', 3000).then(function(r) {
						if (!r || r.ok === false) { common.notify((r && r.error) || _('Test failed'), 'error'); return; }
						var ok = (r.results || []).filter(function(x) { return x.ok; }).length;
						common.notify(_('%s: %d/%d servers reachable').format(g.name, ok, (r.results || []).length), ok > 0 ? 'info' : 'warning');
					}).catch(common.notifyError);
				}),
				common.button(_('Edit'), 'cbi-button-neutral', function() { openGroupEditor(g, false); }),
				common.button(_('Add server'), 'cbi-button-add', function() { openServerEditor(groups, { group: g.name }, true); }),
				common.button(_('Delete group'), 'cbi-button-remove', function() {
					if (!window.confirm(_('Delete group %s and all its servers?').format(g.name))) return;
					common.run(callDelete(g.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
				})
			]);
			card.appendChild(head);
			card.appendChild(E('p', { 'class': 'mos-hint' }, _('Concurrent: %s; description: %s').format(sval(g, 'concurrent', '3'), sval(g, 'description', ''))));
			var servers = g.servers || [];
			if (!servers.length) card.appendChild(E('div', { 'class': 'mos-empty' }, _('No servers in this group')));
			else {
				var rows = servers.map(function(s) {
					return E('tr', {}, [
						E('td', {}, s.tag || s.name), E('td', { 'class': 'mos-nowrap' }, s.addr || ''),
						E('td', {}, s.idle_timeout != null ? s.idle_timeout : '—'),
						E('td', {}, common.badge(bval(s, 'enabled', true), _('Enabled'), _('Disabled'))),
						E('td', { 'class': 'mos-nowrap' }, [
							common.button(_('Edit'), 'cbi-button-neutral', function() { openServerEditor(groups, s, false); }),
							' ',
							common.button(_('Delete'), 'cbi-button-remove', function() {
								if (!window.confirm(_('Delete server %s?').format(s.name))) return;
								common.run(callSrvDelete(s.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
							})
						])
					]);
				});
				card.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
					E('thead', {}, E('tr', {}, [_('Tag'), _('Address'), _('Idle timeout'), _('Status'), _('Actions')].map(function(t) { return E('th', {}, t); }))),
					E('tbody', {}, rows)
				])));
			}
			page.appendChild(card);
		});

		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
