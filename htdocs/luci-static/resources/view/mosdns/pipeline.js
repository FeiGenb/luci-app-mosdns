'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Sequences, steps, listeners and fallbacks / 分流流水线与监听
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callSequences = rpc.declare({ object: 'mosdns', method: 'sequence_list', expect: {} });
var callSeqAdd = rpc.declare({ object: 'mosdns', method: 'sequence_add', params: ['name', 'options', 'apply'], expect: {} });
var callSeqUpdate = rpc.declare({ object: 'mosdns', method: 'sequence_update', params: ['name', 'options', 'apply'], expect: {} });
var callSeqDelete = rpc.declare({ object: 'mosdns', method: 'sequence_delete', params: ['name', 'apply'], expect: {} });
var callEffective = rpc.declare({ object: 'mosdns', method: 'sequence_effective', params: ['sequence'], expect: {} });
var callStepAdd = rpc.declare({ object: 'mosdns', method: 'step_add', params: ['sequence', 'exec', 'name', 'order', 'matches', 'enabled', 'description', 'apply'], expect: {} });
var callStepUpdate = rpc.declare({ object: 'mosdns', method: 'step_update', params: ['name', 'options', 'apply'], expect: {} });
var callStepDelete = rpc.declare({ object: 'mosdns', method: 'step_delete', params: ['name', 'apply'], expect: {} });
var callStepMove = rpc.declare({ object: 'mosdns', method: 'step_move', params: ['name', 'direction', 'apply'], expect: {} });
var callListeners = rpc.declare({ object: 'mosdns', method: 'listener_list', expect: {} });
var callListenerAdd = rpc.declare({ object: 'mosdns', method: 'listener_add', params: ['name', 'protocol', 'listen', 'port', 'entry', 'cert', 'key', 'path', 'src_ip_header', 'idle_timeout', 'enabled', 'description', 'apply'], expect: {} });
var callListenerUpdate = rpc.declare({ object: 'mosdns', method: 'listener_update', params: ['name', 'options', 'apply'], expect: {} });
var callListenerDelete = rpc.declare({ object: 'mosdns', method: 'listener_delete', params: ['name', 'apply'], expect: {} });
var callFallbacks = rpc.declare({ object: 'mosdns', method: 'fallback_list', expect: {} });
var callFallbackAdd = rpc.declare({ object: 'mosdns', method: 'fallback_add', params: ['name', 'options', 'apply'], expect: {} });
var callFallbackUpdate = rpc.declare({ object: 'mosdns', method: 'fallback_update', params: ['name', 'options', 'apply'], expect: {} });
var callFallbackDelete = rpc.declare({ object: 'mosdns', method: 'fallback_delete', params: ['name', 'apply'], expect: {} });
var callApply = rpc.declare({ object: 'mosdns', method: 'config_apply', params: ['restart'], expect: {} });

function sval(o, k, d) { return (!o || o[k] == null) ? (d == null ? '' : d) : o[k]; }
function bval(o, k, d) { var v = o ? o[k] : null; if (v == null) return !!d; return !(v === false || v === '0' || v === 0 || v === 'false'); }
function splitLines(v) { return (v || '').split('\n').map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; }); }
function lines(arr) { return arr == null ? '' : (Array.isArray(arr) ? arr.join('\n') : String(arr)); }
function seqOptions(sequences, value) {
	return sequences.map(function(s) { return { value: s.name }; });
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

function openSeqEditor(seq, isNew) {
	var fName = common.textInput('seq-name', isNew ? '' : seq.name, { 'disabled': isNew ? null : 'disabled', 'placeholder': 'main_seq' });
	var fEnabled = common.checkbox('seq-enabled', isNew ? true : seq.enabled !== false);
	var fAuto = common.checkbox('seq-auto', isNew ? true : !!seq.auto);
	var fDesc = common.textInput('seq-desc', isNew ? '' : (seq.description || ''));
	openModal(isNew ? _('Add sequence') : _('Edit sequence: %s').format(seq.name), [
		common.fieldRow(_('Name (UCI section)'), fName),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Auto-inject built-in steps (query log, ECS, hosts, cache, TTL)'), fAuto),
		common.fieldRow(_('Description'), fDesc)
	], function() {
		var opts = { enabled: fEnabled.checked, auto: fAuto.checked, description: fDesc.value.trim() };
		if (isNew) {
			var name = fName.value.trim();
			if (!name) { common.notify(_('Name is required'), 'error'); return null; }
			return callSeqAdd(name, opts, false);
		}
		return callSeqUpdate(seq.name, opts, false);
	});
}

function openStepEditor(seqNames, step, isNew) {
	var fSeq = common.selectInput('step-seq', seqNames.map(function(s) { return { value: s }; }), isNew ? (seqNames[0] || '') : step.sequence);
	var fName = common.textInput('step-name', isNew ? '' : step.name, { 'placeholder': _('auto generated if left empty') });
	var fExec = common.textInput('step-exec', isNew ? '' : step.exec, { 'placeholder': '$domestic / accept / has_resp / forward udp://223.5.5.5:53' });
	var fMatches = common.textarea('step-matches', isNew ? '' : lines(step.matches), { 'rows': '4', 'placeholder': _('One match expression per line, e.g. qname $set_cn_domain') });
	var fOrder = common.numberInput('step-order', isNew ? 10 : (step.order != null ? step.order : 10), { 'min': '0' });
	var fEnabled = common.checkbox('step-enabled', isNew ? true : step.enabled !== false);
	var fDesc = common.textInput('step-desc', isNew ? '' : (step.description || ''));
	openModal(isNew ? _('Add step') : _('Edit step: %s').format(step.name), [
		common.fieldRow(_('Sequence'), fSeq),
		common.fieldRow(_('Section name'), fName),
		common.fieldRow(_('Exec'), fExec),
		common.fieldRow(_('Matches (all must match; prefix ! to negate)'), fMatches),
		common.fieldRow(_('Order (ascending)'), fOrder),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Description'), fDesc)
	], function() {
		var order = parseInt(fOrder.value, 10);
		if (isNaN(order) || order < 0) { common.notify(_('Order must be a non-negative integer'), 'error'); return null; }
		var matches = splitLines(fMatches.value);
		var exec = fExec.value.trim();
		if (!exec) { common.notify(_('Exec is required'), 'error'); return null; }
		if (isNew) return callStepAdd(fSeq.value, exec, fName.value.trim(), order, matches, fEnabled.checked, fDesc.value.trim(), false);
		return callStepUpdate(step.name, { sequence: fSeq.value, exec: exec, order: order, matches: matches, enabled: fEnabled.checked, description: fDesc.value.trim() }, false);
	});
}

function openListenerEditor(seqNames, l, isNew) {
	var proto = isNew ? 'udp' : (l.protocol || 'udp');
	var fName = common.textInput('lst-name', isNew ? '' : l.name, { 'placeholder': _('auto generated if left empty') });
	var fProto = common.selectInput('lst-proto', [{ value: 'udp' }, { value: 'tcp' }, { value: 'dot' }, { value: 'doh' }, { value: 'doq' }], proto);
	var fListen = common.textInput('lst-listen', isNew ? '0.0.0.0' : (l.listen || '0.0.0.0'), { 'placeholder': '0.0.0.0' });
	var fPort = common.numberInput('lst-port', isNew ? 5335 : (l.port || 5335), { 'min': '1', 'max': '65535' });
	var fEntry = common.textInput('lst-entry', isNew ? (seqNames[0] || '') : (l.entry || ''), { 'placeholder': 'main_seq' });
	var fCert = common.textInput('lst-cert', isNew ? '' : sval(l, 'cert', ''));
	var fKey = common.textInput('lst-key', isNew ? '' : sval(l, 'key', ''));
	var fPath = common.textInput('lst-path', isNew ? '/dns-query' : sval(l, 'path', ''), { 'placeholder': '/dns-query' });
	var fHdr = common.textInput('lst-hdr', isNew ? '' : sval(l, 'src_ip_header', ''));
	var fIdle = common.numberInput('lst-idle', isNew ? 0 : sval(l, 'idle_timeout', 0), { 'min': '0' });
	var fEnabled = common.checkbox('lst-enabled', isNew ? true : bval(l, 'enabled', true));
	var fDesc = common.textInput('lst-desc', isNew ? '' : sval(l, 'description', ''));
	openModal(isNew ? _('Add listener') : _('Edit listener: %s').format(l.name), [
		common.fieldRow(_('Section name'), fName),
		common.fieldRow(_('Protocol'), fProto),
		common.fieldRow(_('Listen IP'), fListen),
		common.fieldRow(_('Port'), fPort),
		common.fieldRow(_('Entry (sequence tag)'), fEntry),
		common.fieldRow(_('TLS certificate (DoT/DoH/DoQ)'), fCert),
		common.fieldRow(_('TLS key (DoT/DoH/DoQ)'), fKey),
		common.fieldRow(_('HTTP path (DoH)'), fPath),
		common.fieldRow(_('Client IP header (DoH, optional)'), fHdr),
		common.fieldRow(_('Idle timeout (s)'), fIdle),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Description'), fDesc)
	], function() {
		var port = parseInt(fPort.value, 10);
		var idle = parseInt(fIdle.value, 10);
		if (isNaN(port) || port < 1 || port > 65535) { common.notify(_('Port must be between 1 and 65535'), 'error'); return null; }
		var opts = {
			protocol: fProto.value, listen: fListen.value.trim(), port: port, entry: fEntry.value.trim(), cert: fCert.value.trim(),
			key: fKey.value.trim(), path: fPath.value.trim(), src_ip_header: fHdr.value.trim(), idle_timeout: isNaN(idle) ? 0 : idle,
			enabled: fEnabled.checked, description: fDesc.value.trim()
		};
		if (isNew) return callListenerAdd(fName.value.trim(), opts.protocol, opts.listen, opts.port, opts.entry, opts.cert, opts.key, opts.path, opts.src_ip_header, opts.idle_timeout, opts.enabled, opts.description, false);
		return callListenerUpdate(l.name, opts, false);
	});
}

function openFallbackEditor(seqNames, fb, isNew) {
	var fName = common.textInput('fb-name', isNew ? '' : fb.name, { 'placeholder': 'fallback_1' });
	var fPrimary = common.textInput('fb-primary', isNew ? '' : sval(fb, 'primary', ''), { 'placeholder': 'sequence or plugin tag' });
	var fSecondary = common.textInput('fb-secondary', isNew ? '' : sval(fb, 'secondary', ''), { 'placeholder': 'sequence or plugin tag' });
	var fThreshold = common.numberInput('fb-threshold', isNew ? 500 : sval(fb, 'threshold', 500), { 'min': '1', 'max': '5000' });
	var fStandby = common.checkbox('fb-standby', isNew ? false : bval(fb, 'always_standby', false));
	var fEnabled = common.checkbox('fb-enabled', isNew ? true : bval(fb, 'enabled', true));
	var fDesc = common.textInput('fb-desc', isNew ? '' : sval(fb, 'description', ''));
	openModal(isNew ? _('Add fallback') : _('Edit fallback: %s').format(fb.name), [
		common.fieldRow(_('Name (UCI section)'), fName),
		common.fieldRow(_('Primary executable tag'), fPrimary),
		common.fieldRow(_('Secondary executable tag'), fSecondary),
		common.fieldRow(_('Threshold (ms)'), fThreshold),
		common.fieldRow(_('Always standby'), fStandby),
		common.fieldRow(_('Enabled'), fEnabled),
		common.fieldRow(_('Description'), fDesc)
	], function() {
		var opts = {
			primary: fPrimary.value.trim(), secondary: fSecondary.value.trim(), threshold: parseInt(fThreshold.value, 10) || 500,
			always_standby: fStandby.checked, enabled: fEnabled.checked, description: fDesc.value.trim()
		};
		if (isNew) {
			var name = fName.value.trim();
			if (!name) { common.notify(_('Name is required'), 'error'); return null; }
			return callFallbackAdd(name, opts, false);
		}
		return callFallbackUpdate(fb.name, opts, false);
	});
}

return view.extend({
	load: function() { return Promise.all([callSequences(), callListeners(), callFallbacks()]); },

	render: function(data) {
		common.loadCss();
		var sequences = ((data[0] && data[0].sequences) || []);
		var listeners = ((data[1] && data[1].listeners) || []);
		var fallbacks = ((data[2] && data[2].fallbacks) || []);
		var seqNames = sequences.map(function(s) { return s.name; });
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('Pipeline and listeners')));
		page.appendChild(E('p', { 'class': 'mos-hint' }, _('A sequence evaluates steps by ascending order. All match expressions of a step must be true; a plain executable continues, accept/reject return. goto/jump change the chain.')));

		page.appendChild(E('div', { 'class': 'mos-toolbar' }, [
			common.button(_('Add sequence'), 'cbi-button-add', function() { openSeqEditor(null, true); }),
			common.button(_('Add listener'), 'cbi-button-add', function() { openListenerEditor(seqNames, null, true); }),
			common.button(_('Add fallback'), 'cbi-button-add', function() { openFallbackEditor(seqNames, null, true); }),
			common.button(_('Apply'), 'cbi-button-apply', function() {
				if (!window.confirm(_('Apply current configuration and restart mosdns?'))) return;
				common.run(callApply(true), _('Configuration applied')).then(function(r) { if (r) setTimeout(common.reload, 800); });
			})
		]));

		// Sequences and steps / 流水线与步骤
		if (!sequences.length) page.appendChild(E('div', { 'class': 'mos-empty' }, _('No sequences configured.')));
		sequences.forEach(function(seq) {
			var card = E('div', { 'class': 'mos-section' });
			card.appendChild(E('div', { 'class': 'mos-toolbar' }, [
				E('h3', {}, seq.name + ' '),
				common.badge(seq.enabled !== false, _('Enabled'), _('Disabled')),
				E('span', { 'class': 'mos-badge' }, seq.auto ? _('Auto steps') : _('Manual')),
				E('span', { 'class': 'mos-spacer' }),
				common.button(_('Add step'), 'cbi-button-add', function() { openStepEditor(seqNames, { sequence: seq.name }, true); }),
				common.button(_('Edit'), 'cbi-button-neutral', function() { openSeqEditor(seq, false); }),
				common.button(_('Effective YAML'), 'cbi-button-action', function() {
					callEffective(seq.name).then(function(r) {
						if (!r || r.ok === false) { common.notify((r && r.error) || _('Failed'), 'error'); return; }
						var text = (r.effective && r.effective.yaml) ? r.effective.yaml : (r.yaml || '');
						var body = [];
						if (r.errors && r.errors.length) body.push(E('div', { 'class': 'mos-err' }, r.errors.join('; ')));
						if (r.warnings && r.warnings.length) body.push(E('div', { 'class': 'mos-warn' }, r.warnings.join('; ')));
						body.push(common.preBlock(text || JSON.stringify(r.effective || {}, null, 2), 'mos-log'));
						ui.showModal(_('Effective YAML for sequence %s').format(seq.name), [
							E('div', {}, body),
							E('div', { 'class': 'right' }, common.button(_('Close'), 'cbi-button-neutral', ui.hideModal))
						]);
					}).catch(common.notifyError);
				}),
				common.button(_('Delete'), 'cbi-button-remove', function() {
					if (!window.confirm(_('Delete sequence %s and its steps?').format(seq.name))) return;
					common.run(callSeqDelete(seq.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
				})
			]));
			if (seq.description) card.appendChild(E('p', { 'class': 'mos-hint' }, seq.description));
			var steps = seq.steps || [];
			if (!steps.length) card.appendChild(E('div', { 'class': 'mos-empty' }, _('No steps in this sequence')));
			else {
				var rows = steps.map(function(st, idx) {
					return E('tr', {}, [
						E('td', {}, String(st.order)), E('td', {}, st.name), E('td', { 'class': 'mos-nowrap' }, st.exec),
						E('td', {}, (st.matches || []).join('; ') || '—'),
						E('td', {}, common.badge(st.enabled !== false, _('Enabled'), _('Disabled'))),
						E('td', { 'class': 'mos-nowrap' }, [
							common.button('↑', 'cbi-button-neutral', function() {
								common.run(callStepMove(st.name, 'up', false), _('Moved')).then(function(r) { if (r) common.reload(); });
							}), ' ',
							common.button('↓', 'cbi-button-neutral', function() {
								common.run(callStepMove(st.name, 'down', false), _('Moved')).then(function(r) { if (r) common.reload(); });
							}), ' ',
							common.button(_('Edit'), 'cbi-button-neutral', function() { openStepEditor(seqNames, st, false); }), ' ',
							common.button(_('Delete'), 'cbi-button-remove', function() {
								if (!window.confirm(_('Delete step %s?').format(st.name))) return;
								common.run(callStepDelete(st.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
							})
						])
					]);
				});
				card.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
					E('thead', {}, E('tr', {}, [_('Order'), _('Name'), _('Exec'), _('Matches'), _('Status'), _('Actions')].map(function(t) { return E('th', {}, t); }))),
					E('tbody', {}, rows)
				])));
			}
			page.appendChild(card);
		});

		// Listeners / 监听
		var lBox = E('div', { 'class': 'mos-section' });
		lBox.appendChild(E('h3', {}, _('Listeners')));
		if (!listeners.length) lBox.appendChild(E('div', { 'class': 'mos-empty' }, _('No listeners configured')));
		else {
			var lrows = listeners.map(function(l) {
				return E('tr', {}, [
					E('td', {}, l.name), E('td', {}, l.protocol || 'udp'),
					E('td', { 'class': 'mos-nowrap' }, (l.listen || '') + ':' + (l.port || '')),
					E('td', {}, l.entry || ''),
					E('td', {}, common.badge(l.enabled !== false, _('Enabled'), _('Disabled'))),
					E('td', { 'class': 'mos-nowrap' }, [
						common.button(_('Edit'), 'cbi-button-neutral', function() { openListenerEditor(seqNames, l, false); }), ' ',
						common.button(_('Delete'), 'cbi-button-remove', function() {
							if (!window.confirm(_('Delete listener %s?').format(l.name))) return;
							common.run(callListenerDelete(l.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
						})
					])
				]);
			});
			lBox.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
				E('thead', {}, E('tr', {}, [_('Name'), _('Protocol'), _('Listen'), _('Entry'), _('Status'), _('Actions')].map(function(t) { return E('th', {}, t); }))),
				E('tbody', {}, lrows)
			])));
		}
		page.appendChild(lBox);

		// Fallbacks / 回退
		var fBox = E('div', { 'class': 'mos-section' });
		fBox.appendChild(E('h3', {}, _('Fallbacks')));
		if (!fallbacks.length) fBox.appendChild(E('div', { 'class': 'mos-empty' }, _('No fallbacks configured')));
		else {
			var frows = fallbacks.map(function(fb) {
				return E('tr', {}, [
					E('td', {}, fb.name), E('td', {}, sval(fb, 'primary', '')), E('td', {}, sval(fb, 'secondary', '')),
					E('td', {}, sval(fb, 'threshold', '500') + ' ms'),
					E('td', {}, common.badge(bval(fb, 'enabled', true), _('Enabled'), _('Disabled'))),
					E('td', { 'class': 'mos-nowrap' }, [
						common.button(_('Edit'), 'cbi-button-neutral', function() { openFallbackEditor(seqNames, fb, false); }), ' ',
						common.button(_('Delete'), 'cbi-button-remove', function() {
							if (!window.confirm(_('Delete fallback %s?').format(fb.name))) return;
							common.run(callFallbackDelete(fb.name, false), _('Deleted')).then(function(r) { if (r) common.reload(); });
						})
					])
				]);
			});
			fBox.appendChild(E('div', { 'class': 'mos-table-wrap' }, E('table', { 'class': 'mos-table' }, [
				E('thead', {}, E('tr', {}, [_('Name'), _('Primary'), _('Secondary'), _('Threshold'), _('Status'), _('Actions')].map(function(t) { return E('th', {}, t); }))),
				E('tbody', {}, frows)
			])));
		}
		page.appendChild(fBox);

		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
