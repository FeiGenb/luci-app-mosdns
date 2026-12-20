'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Geo data management / geo 数据管理
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callStatus = rpc.declare({ object: 'mosdns', method: 'geo_status', expect: {} });
var callUpdate = rpc.declare({ object: 'mosdns', method: 'geo_update', params: ['kind', 'url', 'categories'], expect: {} });
var callExtract = rpc.declare({ object: 'mosdns', method: 'geo_extract', params: ['kind', 'category'], expect: {} });
var callRollback = rpc.declare({ object: 'mosdns', method: 'geo_rollback', params: ['kind', 'backup'], expect: {} });
var callSchedule = rpc.declare({ object: 'mosdns', method: 'geo_schedule_apply', params: ['enabled', 'auto_time', 'auto_days'], expect: {} });

function sval(o, k, d) { return (!o || o[k] == null) ? (d == null ? '' : d) : o[k]; }
function splitCats(v) { return (v || '').split(/[,\s]+/).map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; }); }

return view.extend({
	load: function() { return callStatus(); },

	render: function(data) {
		common.loadCss();
		var st = data || {};
		var kinds = st.kinds || {};
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('Geo data')));
		page.appendChild(E('p', { 'class': 'mos-hint' }, _('mosdns 5.3.3 does not read v2ray .dat files directly. Files are stored under /etc/mosdns/geo/source, converted on demand into plain domain/IP lists under /etc/mosdns/geo/<kind>/<category>.txt, and referenced by rule sets.')));

		// Update panel / 更新面板
		var upBox = E('div', { 'class': 'mos-section' });
		upBox.appendChild(E('h3', {}, _('Download / update data')));
		var fKind = common.selectInput('geo-up-kind', [{ value: 'all', label: _('All (geosite + geoip)') }, { value: 'geosite', label: 'geosite' }, { value: 'geoip', label: 'geoip' }], 'all');
		var fUrl = common.textInput('geo-up-url', '', { 'placeholder': _('Leave empty to use the URL from configuration') });
		var fCats = common.textInput('geo-up-cats', '', { 'placeholder': _('Optional categories, comma separated (single kind only)') });
		upBox.appendChild(common.fieldRow(_('Kind'), fKind));
		upBox.appendChild(common.fieldRow(_('Custom URL'), fUrl));
		upBox.appendChild(common.fieldRow(_('Categories to extract (optional)'), fCats));
		var resBox = E('div', {});
		upBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Update data'), 'cbi-button-action', function() {
				var kind = fKind.value, url = fUrl.value.trim();
				var cats = splitCats(fCats.value);
				if (kind === 'all' && cats.length) { common.notify(_('Categories can only be used with a single kind'), 'error'); return; }
				if (!window.confirm(_('Download and replace the current geo data? The previous file is backed up for rollback.'))) return;
				resBox.textContent = _('Downloading and validating, this may take a while...');
				var args = [kind, url];
				if (cats.length) args.push(cats);
				Promise.resolve(callUpdate.apply(null, args)).then(function(r) {
					while (resBox.firstChild) resBox.removeChild(resBox.firstChild);
					if (!r || r.ok === false) {
						var errs = [];
						if (r && r.results) r.results.forEach(function(x) { if (!x.ok) errs.push(x.kind + ': ' + (x.error || 'failed')); })
						if (r && r.error) errs.push(r.error);
						resBox.appendChild(E('div', { 'class': 'mos-err' }, errs.join('; ') || _('Update failed')));
						return;
					}
					var summary = [];
					(r.results || []).forEach(function(x) {
						if (x.ok === false) { summary.push(E('div', { 'class': 'mos-err' }, x.kind + ': ' + (x.error || 'failed'))); return; }
						summary.push(E('div', { 'class': 'mos-ok' }, _('%s updated: %s bytes, %s categories').format(x.kind, x.size, x.categories_count)));
						(x.extracted || []).forEach(function(e) {
							summary.push(E('div', { 'class': e.ok ? 'mos-hint' : 'mos-err' }, '  ' + e.category + ': ' + (e.ok ? _('%d lines extracted').format(e.lines) : (e.error || 'failed'))));
						});
					});
					resBox.appendChild(E('div', {}, summary));
					setTimeout(common.reload, 1500);
				}).catch(function(e) { while (resBox.firstChild) resBox.removeChild(resBox.firstChild); resBox.appendChild(E('div', { 'class': 'mos-err' }, common.errMsg(e))); });
			})
		]));
		upBox.appendChild(E('div', { 'class': 'mos-hint' }, _('Downloads are validated as geo data before replacing the existing file. A copy of the old file is kept in /etc/mosdns/backups.')));
		upBox.appendChild(resBox);
		page.appendChild(upBox);

		// Per-kind status / 各类数据状态
		['geosite', 'geoip'].forEach(function(k) {
			var info = kinds[k] || {};
			var card = E('div', { 'class': 'mos-section' });
			var sched = st.settings || {};
			card.appendChild(E('div', { 'class': 'mos-toolbar' }, [
				E('h3', {}, k),
				common.badge(!!info.valid, _('Valid'), _('Missing/Invalid')),
				E('span', { 'class': 'mos-spacer' }),
				common.button(_('Rollback latest backup'), 'cbi-button-reset', function() {
					if (!window.confirm(_('Replace current %s data with the latest backup?').format(k))) return;
					common.run(callRollback(k, ''), _('Backup restored')).then(function(r) { if (r) setTimeout(common.reload, 600); });
				})
			]));
			var meta = [];
			meta.push(_('Path: %s').format(sval(info, 'path', '')));
			if (info.size != null) meta.push(_('Size: %s bytes').format(info.size));
			if (info.categories_count != null) meta.push(_('Categories: %s').format(info.categories_count));
			if (info.updated) meta.push(_('Updated: %s (%s)').format(common.fmtTime(info.updated.ts), info.updated.url || ''));
			card.appendChild(E('p', { 'class': 'mos-hint' }, meta.join(' · ')));
			if (info.error) card.appendChild(E('div', { 'class': 'mos-err' }, info.error));

			// Extracted files / 已提取文件
			if (info.extracted_files && info.extracted_files.length) {
				card.appendChild(E('h4', {}, _('Extracted files')));
				var xrows = info.extracted_files.slice(0, 100).map(function(f) {
					return E('tr', {}, [E('td', {}, f.name), E('td', {}, f.size != null ? f.size : '—')]);
				});
				card.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
					E('thead', {}, E('tr', {}, [E('th', {}, _('File')), E('th', {}, _('Size (bytes)'))])),
					E('tbody', {}, xrows)
				])));
			}

			// Category search + extract / 类别搜索与提取
			card.appendChild(E('h4', {}, _('Categories')));
			var fSearch = common.textInput('geo-search-' + k, '', { 'placeholder': _('Search categories...') });
			var listBox = E('div', { 'class': 'mos-cat-list' });
			var allCats = info.categories || [];
			function renderCats() {
				while (listBox.firstChild) listBox.removeChild(listBox.firstChild);
				var q = fSearch.value.trim().toLowerCase();
				var matched = allCats.filter(function(c) { return !q || String(c.name).toLowerCase().indexOf(q) >= 0; });
				if (!matched.length) { listBox.appendChild(E('div', { 'class': 'mos-empty' }, _('No matching categories'))); return; }
				matched.slice(0, 80).forEach(function(c) {
					listBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
						E('span', {}, c.name + ' (' + c.count + ')'),
						E('span', { 'class': 'mos-spacer' }),
						common.button(_('Extract'), 'cbi-button-action', function() {
							common.run(callExtract(k, c.name), _('Extracted %s').format(c.name)).then(function(r) { if (r) setTimeout(common.reload, 600); });
						})
					]));
				});
				if (matched.length > 80) listBox.appendChild(E('div', { 'class': 'mos-hint' }, _('Showing the first 80 of %d matches; refine the search.').format(matched.length)));
			}
			fSearch.addEventListener('input', renderCats);
			card.appendChild(fSearch);
			card.appendChild(listBox);
			renderCats();
			page.appendChild(card);
		});

		// Auto update schedule / 自动更新
		var schBox = E('div', { 'class': 'mos-section' });
		schBox.appendChild(E('h3', {}, _('Automatic update')));
		var sched = st.settings || {};
		var fEnabled = common.checkbox('geo-sched-enabled', !!sched.auto_update);
		var fTime = common.textInput('geo-sched-time', sched.auto_time || '04:00', { 'placeholder': 'HH:MM' });
		var fDays = common.selectInput('geo-sched-days', [{ value: 'daily', label: _('Daily') }, { value: 'weekly', label: _('Weekly (Sunday)') }], sched.auto_days || 'daily');
		schBox.appendChild(common.fieldRow(_('Enable schedule'), fEnabled));
		schBox.appendChild(common.fieldRow(_('Time (24h HH:MM)'), fTime));
		schBox.appendChild(common.fieldRow(_('Frequency'), fDays));
		schBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Save schedule'), 'cbi-button-apply', function() {
				common.run(callSchedule(fEnabled.checked, fTime.value.trim(), fDays.value), _('Schedule saved')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			})
		]));
		schBox.appendChild(E('p', { 'class': 'mos-hint' }, _('Runs ubus call mosdns geo_update via /etc/crontabs/root with a marked block. Requires cron service enabled (not modified by this plugin).')));
		page.appendChild(schBox);

		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
