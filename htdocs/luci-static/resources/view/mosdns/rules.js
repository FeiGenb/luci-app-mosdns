'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Rule sets (domain/ip) and presets / 域名与 IP 规则集
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callRules = rpc.declare({ object: 'mosdns', method: 'rule_list', expect: {} });
var callAdd = rpc.declare({ object: 'mosdns', method: 'rule_add', params: ['name', 'kind', 'exps', 'files', 'enabled', 'description', 'apply'], expect: {} });
var callUpdate = rpc.declare({ object: 'mosdns', method: 'rule_update', params: ['name', 'options', 'apply'], expect: {} });
var callDelete = rpc.declare({ object: 'mosdns', method: 'rule_delete', params: ['name', 'apply'], expect: {} });
var callAddItems = rpc.declare({ object: 'mosdns', method: 'rule_add_items', params: ['name', 'items', 'apply'], expect: {} });
var callRemoveItems = rpc.declare({ object: 'mosdns', method: 'rule_remove_items', params: ['name', 'items', 'apply'], expect: {} });
var callImport = rpc.declare({ object: 'mosdns', method: 'rule_import', params: ['name', 'content', 'mode', 'kind', 'description', 'apply'], expect: {} });
var callPresets = rpc.declare({ object: 'mosdns', method: 'rule_preset_list', expect: {} });
var callPresetApply = rpc.declare({ object: 'mosdns', method: 'rule_preset_apply', params: ['preset', 'sequence', 'domestic', 'overseas', 'apply'], expect: {} });
var callFromGeo = rpc.declare({ object: 'mosdns', method: 'rule_from_geo', params: ['name', 'kind', 'category', 'description', 'apply'], expect: {} });
var callSequences = rpc.declare({ object: 'mosdns', method: 'sequence_list', expect: {} });
var callUpstreams = rpc.declare({ object: 'mosdns', method: 'upstream_list', expect: {} });
var callApply = rpc.declare({ object: 'mosdns', method: 'config_apply', params: ['restart'], expect: {} });

function splitLines(v) { return (v || '').split('\n').map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; }); }
function lines(arr) { return arr == null ? '' : (Array.isArray(arr) ? arr.join('\n') : String(arr)); }
function findSection(list, key, name) {
	for (var i = 0; i < (list || []).length; i++) if (list[i][key] === name) return list[i];
	return null;
}
function openModal(title, fields, saveFn) {
	ui.showModal(title, [
		E('div', { 'class': 'mos-modal-form' }, fields),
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

function openSetEditor(sec, isNew) {
	var fName = common.textInput('rule-name', isNew ? '' : sec.name, { 'disabled': isNew ? null : 'disabled', 'placeholder': 'my_set' });
	var fKind = common.selectInput('rule-kind', [{ value: 'domain', label: _('Domain') }, { value: 'ip', label: _('IP / CIDR') }], isNew ? 'domain' : (sec.kind || 'domain'));
	var fEnabled = common.checkbox('rule-enabled', isNew ? true : sec.enabled !== false);
	var fDesc = common.textInput('rule-desc', isNew ? '' : (sec.description || ''));
	var fExps = common.textarea('rule-exps', isNew ? '' : lines(sec.exps), { 'rows': '10', 'placeholder': _('One entry per line, e.g. domain:example.com, suffix:example.org, keyword:ad, regexp:^ad.*, 1.2.3.0/24') });
	var fFiles = common.textarea('rule-files', isNew ? '' : lines(sec.files), { 'rows': '3', 'placeholder': '/etc/mosdns/geosite/cn.txt' });
	var fields = [
		common.fieldRow(_('Name (UCI section, cannot be changed later)'), fName),
		common.fieldRow(_('Kind'), fKind),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Description'), fDesc),
		common.fieldRow(_('Expressions'), fExps),
		common.fieldRow(_('Files'), fFiles)
	];
	openModal(isNew ? _('Add rule set') : _('Edit rule set: %s').format(sec.name), fields, function() {
		var opts = {
			kind: fKind.value, enabled: fEnabled.checked, description: fDesc.value.trim(),
			exps: splitLines(fExps.value), files: splitLines(fFiles.value)
		};
		if (isNew) {
			var name = fName.value.trim();
			if (!name) { common.notify(_('Name is required'), 'error'); return null; }
			return callAdd(name, opts.kind, opts.exps, opts.files, opts.enabled, opts.description, false);
		}
		return callUpdate(sec.name, opts, false);
	});
}

function openItemsModal(sec, mode) {
	var fItems = common.textarea('rule-items', '', { 'rows': '10', 'placeholder': _('One entry per line') });
	openModal(mode === 'add' ? _('Batch add to %s').format(sec.name) : _('Batch remove from %s').format(sec.name), [
		common.fieldRow(_('Items (one per line)'), fItems)
	], function() {
		var items = splitLines(fItems.value);
		if (!items.length) { common.notify(_('No items entered'), 'error'); return null; }
		return mode === 'add' ? callAddItems(sec.name, items, false) : callRemoveItems(sec.name, items, false);
	});
}

function exportSet(sec) {
	var content = lines(sec.exps || []);
	var body = [
		E('p', { 'class': 'mos-hint' }, _('Rule set %s (%s)').format(sec.name, sec.kind || 'domain')),
		common.preBlock(content, 'mos-log'),
	];
	ui.showModal(_('Export rule set: %s').format(sec.name), [
		E('div', {}, body),
		E('div', { 'class': 'right mos-toolbar' }, [
			common.button(_('Download'), 'cbi-button-action', function() {
				var blob = new Blob([content + '\n'], { type: 'text/plain' });
				var a = E('a', { 'href': URL.createObjectURL(blob), 'download': sec.name + '.txt' });
				document.body.appendChild(a);
				a.click();
				setTimeout(function() { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
			}),
			common.button(_('Close'), 'cbi-button-neutral', ui.hideModal)
		])
	]);
}

function openImportModal(sets) {
	var fName = common.textInput('imp-name', '', { 'placeholder': 'my_set' });
	var fKind = common.selectInput('imp-kind', [{ value: 'domain', label: _('Domain') }, { value: 'ip', label: _('IP / CIDR') }], 'domain');
	var fMode = common.selectInput('imp-mode', [{ value: 'append', label: _('Append') }, { value: 'replace', label: _('Replace') }], 'append');
	var fDesc = common.textInput('imp-desc', '');
	var fContent = common.textarea('imp-content', '', { 'rows': '12', 'placeholder': _('Paste rules, one per line; # comments are ignored') });
	openModal(_('Import rules'), [
		common.fieldRow(_('Target set name'), fName),
		common.fieldRow(_('Kind (used when creating)'), fKind),
		common.fieldRow(_('Mode'), fMode),
		common.fieldRow(_('Description'), fDesc),
		common.fieldRow(_('Content'), fContent)
	], function() {
		var name = fName.value.trim();
		if (!name) { common.notify(_('Name is required'), 'error'); return null; }
		return callImport(name, fContent.value, fMode.value, fKind.value, fDesc.value.trim(), false);
	});
}

function openGeoModal() {
	var fName = common.textInput('geo-name', '', { 'placeholder': 'geosite_cn' });
	var fKind = common.selectInput('geo-kind', [{ value: 'geosite', label: 'geosite' }, { value: 'geoip', label: 'geoip' }], 'geosite');
	var fCat = common.textInput('geo-cat', '', { 'placeholder': 'cn' });
	var fDesc = common.textInput('geo-desc', '');
	openModal(_('Create rule set from geo category'), [
		common.fieldRow(_('Set name'), fName),
		common.fieldRow(_('Data kind'), fKind),
		common.fieldRow(_('Category'), fCat),
		common.fieldRow(_('Description'), fDesc)
	], function() {
		var name = fName.value.trim(), cat = fCat.value.trim();
		if (!name || !cat) { common.notify(_('Name and category are required'), 'error'); return null; }
		return callFromGeo(name, fKind.value, cat, fDesc.value.trim(), false);
	});
}

function openPresetModal(preset, sequences, groups) {
	var fPreset = common.selectInput('preset-id', [{ value: preset.id, label: preset.name }], preset.id);
	var fSeq = common.selectInput('preset-seq', sequences.map(function(s) { return { value: s.name }; }), sequences.length ? sequences[0].name : '');
	var fDom = common.selectInput('preset-dom', groups.map(function(g) { return { value: g.name }; }), groups.length ? groups[0].name : '');
	var fOver = common.selectInput('preset-over', groups.map(function(g) { return { value: g.name }; }), groups.length > 1 ? groups[1].name : (groups.length ? groups[0].name : ''));
	openModal(_('Apply preset: %s').format(preset.name), [
		E('p', { 'class': 'mos-hint' }, preset.description || ''),
		E('p', { 'class': 'mos-hint' }, _('Required extracted files: %s').format((preset.requires || []).join(', '))),
		common.fieldRow(_('Sequence'), fSeq),
		common.fieldRow(_('Domestic upstream group'), fDom),
		common.fieldRow(_('Overseas upstream group'), fOver)
	], function() {
		if (!fSeq.value || !fDom.value || !fOver.value) { common.notify(_('Sequence and both upstream groups are required'), 'error'); return null; }
		return callPresetApply(fPreset.value, fSeq.value, fDom.value, fOver.value, false);
	});
}

return view.extend({
	load: function() {
		return Promise.all([callRules(), callPresets(), callSequences(), callUpstreams()]);
	},

	render: function(data) {
		common.loadCss();
		var sets = ((data[0] && data[0].sets) || []);
		var presets = ((data[1] && data[1].presets) || []);
		var sequences = ((data[2] && data[2].sequences) || []);
		var groups = ((data[3] && data[3].groups) || []);
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('Rules')));
		page.appendChild(E('p', { 'class': 'mos-hint' }, _('Rule sets are domain_set/ip_set plugins. Expressions: full:domain, domain:example.com, suffix:example.com, keyword:ad, regexp:^ad.*; IP entries are plain CIDR/IP.')));

		page.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Add rule set'), 'cbi-button-add', function() { openSetEditor(null, true); }),
			common.button(_('Import rules'), 'cbi-button-action', function() { openImportModal(sets); }),
			common.button(_('Create set from geo'), 'cbi-button-neutral', function() { openGeoModal(); }),
			common.button(_('Apply'), 'cbi-button-apply', function() {
				if (!window.confirm(_('Apply current configuration and restart mosdns?'))) return;
				common.run(callApply(true), _('Configuration applied')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			})
		]));

		// Presets / 预设模板
		if (presets.length) {
			var pBox = E('div', { 'class': 'mos-section' });
			pBox.appendChild(E('h3', {}, _('Presets')));
			presets.forEach(function(p) {
				pBox.appendChild(E('div', { 'class': 'mos-toolbar' }, [
					E('strong', {}, p.name), E('span', { 'class': 'mos-hint' }, p.description || ''),
					common.button(_('Apply preset'), 'cbi-button-action', function() { openPresetModal(p, sequences, groups); })
				]));
				pBox.appendChild(E('p', { 'class': 'mos-hint' }, _('Requires extracted files: %s').format((p.requires || []).join(', '))));
			});
			page.appendChild(pBox);
		}

		if (!sets.length) page.appendChild(E('div', { 'class': 'mos-empty' }, _('No rule sets configured.')));

		sets.forEach(function(sec) {
			var card = E('div', { 'class': 'mos-section' });
			var exps = sec.exps || [];
			var files = sec.files || [];
			card.appendChild(E('div', { 'class': 'mos-toolbar' }, [
				E('h3', {}, sec.name), common.badge(sec.enabled !== false, _('Enabled'), _('Disabled')),
				E('span', { 'class': 'mos-badge' }, sec.kind === 'ip' ? _('IP') : _('Domain')),
				E('span', { 'class': 'mos-spacer' }),
				common.button(_('Edit'), 'cbi-button-neutral', function() { openSetEditor(sec, false); }),
				common.button(_('Batch add'), 'cbi-button-add', function() { openItemsModal(sec, 'add'); }),
				common.button(_('Batch remove'), 'cbi-button-remove', function() { openItemsModal(sec, 'remove'); }),
				common.button(_('Export'), 'cbi-button-neutral', function() { exportSet(sec); }),
				common.button(_('Delete'), 'cbi-button-remove', function() {
					if (!window.confirm(_('Delete rule set %s? References to it in other steps/files will break.').format(sec.name))) return;
					common.run(callDelete(sec.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
				})
			]));
			card.appendChild(E('p', { 'class': 'mos-hint' }, _('%d inline entries, %d files%s').format(exps.length, files.length, sec.description ? (' — ' + sec.description) : '')));
			if (files.length) card.appendChild(E('p', { 'class': 'mos-hint' }, _('Files: %s').format(files.join(', '))));
			if (exps.length) card.appendChild(common.preBlock(exps.slice(0, 10).join('\n') + (exps.length > 10 ? '\n… (' + (exps.length - 10) + ' more)' : ''), 'mos-log'));
			page.appendChild(card);
		});
		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
