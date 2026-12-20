'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Shared LuCI helpers for the mosdns views / mosdns 页面公共辅助函数
'require baseclass';
'require ui';

var cssLoaded = false;

function loadCss() {
	if (cssLoaded) return;
	cssLoaded = true;
	var href = (typeof L !== 'undefined' && L.resource) ? L.resource('mosdns/style.css') : '/luci-static/resources/mosdns/style.css';
	document.head.appendChild(E('link', { 'rel': 'stylesheet', 'type': 'text/css', 'href': href }));
}

function errMsg(err) {
	if (err == null) return _('Unknown error');
	if (typeof err === 'string') return err;
	if (err.message) return err.message;
	if (err.error) return err.error;
	try { return JSON.stringify(err); } catch (e) { return String(err); }
}

function notify(msg, level) {
	ui.addNotification(null, E('p', {}, msg), level || 'info');
}

function notifyError(err) {
	notify(_('Operation failed: %s').format(errMsg(err)), 'error');
}

function fieldRow(label, input) {
	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, label),
		E('div', { 'class': 'cbi-value-field' }, input)
	]);
}

function textInput(id, value, attrs) {
	var a = { 'type': 'text', 'id': id, 'class': 'cbi-input-text', 'value': value == null ? '' : String(value) };
	if (attrs) for (var k in attrs) a[k] = attrs[k];
	return E('input', a);
}

function numberInput(id, value, attrs) {
	var a = { 'type': 'number', 'id': id, 'class': 'cbi-input-text', 'value': value == null ? '' : String(value) };
	if (attrs) for (var k in attrs) a[k] = attrs[k];
	return E('input', a);
}

function checkbox(id, checked, text) {
	var box = E('input', { 'type': 'checkbox', 'id': id, 'class': 'cbi-input-checkbox' });
	box.checked = !!checked;
	if (text == null) return box;
	return E('label', { 'class': 'mos-check-label' }, [box, ' ', text]);
}

function selectInput(id, options, value, attrs) {
	var sel = E('select', { 'id': id, 'class': 'cbi-input-select' });
	if (attrs) for (var k in attrs) sel.setAttribute(k, attrs[k]);
	(options || []).forEach(function(o) {
		var opt = E('option', { 'value': o.value == null ? '' : String(o.value) }, o.label == null ? String(o.value) : o.label);
		sel.appendChild(opt);
	});
	if (value != null) sel.value = String(value);
	return sel;
}

function textarea(id, value, attrs) {
	var a = { 'id': id, 'class': 'cbi-input-textarea mos-textarea', 'rows': '6' };
	if (attrs) for (var k in attrs) a[k] = attrs[k];
	return E('textarea', a, value == null ? '' : String(value));
}

function button(label, cls, onclick) {
	return E('button', { 'type': 'button', 'class': 'cbi-button ' + (cls || 'cbi-button-neutral'), 'click': onclick }, label);
}

function badge(ok, textOk, textBad) {
	return E('span', { 'class': 'mos-badge ' + (ok ? 'is-ok' : 'is-bad') }, ok ? (textOk || _('Enabled')) : (textBad || _('Disabled')));
}

function preBlock(text, cls) {
	return E('pre', { 'class': 'mos-pre ' + (cls || '') }, text == null ? '' : String(text));
}

function truncate(s, n) {
	s = s == null ? '' : String(s);
	return s.length > n ? s.substr(0, n - 1) + '…' : s;
}

function fmtMs(v) {
	return v == null ? '—' : (Number(v).toFixed(2) + ' ms');
}

function fmtPercent(v) {
	return v == null ? '—' : (Number(v) * 100).toFixed(1) + '%';
}

function fmtUptime(sec) {
	if (sec == null) return '—';
	sec = Number(sec);
	var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
	if (d > 0) return '%dd %dh %dm'.format(d, h, m);
	if (h > 0) return '%dh %dm'.format(h, m);
	return '%dm %ds'.format(m, Math.floor(sec % 60));
}

function fmtTime(ts) {
	if (ts == null) return '—';
	var d = new Date(Number(ts) * 1000);
	return d.toLocaleString();
}

function toastResult(r, okText) {
	if (r == null) { notify(_('No response from backend'), 'error'); return false; }
	if (r.ok === false) { notify(r.error || _('Operation failed'), 'error'); return false; }
	notify(okText || _('Saved'), 'info');
	return true;
}

function run(promise, okText) {
	return promise.then(function(r) {
		var ok = toastResult(r, okText);
		return r;
	}).catch(function(e) { notifyError(e); return null; });
}

function reload() { window.location.reload(); }

return baseclass.extend({
	loadCss: loadCss,
	errMsg: errMsg,
	notify: notify,
	notifyError: notifyError,
	fieldRow: fieldRow,
	textInput: textInput,
	numberInput: numberInput,
	checkbox: checkbox,
	selectInput: selectInput,
	textarea: textarea,
	button: button,
	badge: badge,
	preBlock: preBlock,
	truncate: truncate,
	fmtMs: fmtMs,
	fmtPercent: fmtPercent,
	fmtUptime: fmtUptime,
	fmtTime: fmtTime,
	toastResult: toastResult,
	run: run,
	reload: reload
});
