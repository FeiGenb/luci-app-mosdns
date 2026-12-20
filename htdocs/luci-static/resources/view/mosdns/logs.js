'use strict';
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Log viewer / 日志查看
'require view';
'require rpc';
'require ui';
'require mosdns/common as common';

var callRead = rpc.declare({ object: 'mosdns', method: 'log_read', params: ['type', 'lines', 'filter', 'level'], expect: {} });
var callExport = rpc.declare({ object: 'mosdns', method: 'log_export', params: ['type', 'filter', 'level'], expect: {} });
var callClear = rpc.declare({ object: 'mosdns', method: 'log_clear', params: ['type'], expect: {} });

return view.extend({
	load: function() { return callRead('service', 200, '', ''); },

	render: function(initial) {
		common.loadCss();
		var curType = 'service';
		var curData = initial || {};
		var page = E('div', { 'class': 'mos-wrap' });
		page.appendChild(E('h2', {}, _('Logs')));
		page.appendChild(E('p', { 'class': 'mos-hint' }, _('Logs are read from the mosdns log file by the rpcd backend. Query logs are "query summary" lines inside the main log. Secrets are redacted before being returned.')));

		var fType = common.selectInput('log-type', [{ value: 'service', label: _('Service log') }, { value: 'query', label: _('Query log (query summary)') }], 'service');
		var fLines = common.selectInput('log-lines', [{ value: '100' }, { value: '200' }, { value: '500' }, { value: '1000' }, { value: '2000' }], '200');
		var fLevel = common.selectInput('log-level', [{ value: '', label: _('All levels') }, { value: 'debug', label: 'debug' }, { value: 'info', label: 'info' }, { value: 'warn', label: 'warn' }, { value: 'error', label: 'error' }], '');
		var fFilter = common.textInput('log-filter', '', { 'placeholder': _('Substring filter (case-insensitive)') });

		var info = E('div', { 'class': 'mos-hint' });
		var viewBox = E('div', {});
		var loadError = E('div', {});

		function renderData(r) {
			while (viewBox.firstChild) viewBox.removeChild(viewBox.firstChild);
			while (loadError.firstChild) loadError.removeChild(loadError.firstChild);
			if (!r || r.ok === false) {
				info.textContent = '';
				loadError.appendChild(E('div', { 'class': 'mos-err' }, (r && r.error) || _('Failed to read log')));
				loadError.appendChild(common.button(_('Retry'), 'cbi-button-neutral', refresh));
				return;
			}
			info.textContent = _('File: %s · %d matched / %d lines · showing last %d').format(r.path || '—', r.matched_lines || 0, r.total_lines || 0, r.returned || 0);
			if (!r.exists) { viewBox.appendChild(E('div', { 'class': 'mos-empty' }, _('Log file does not exist yet. Make sure main.log_file is set and mosdns is running.'))); return; }
			if (!r.lines || !r.lines.length) { viewBox.appendChild(E('div', { 'class': 'mos-empty' }, _('No log lines match the current filter.'))); return; }
			viewBox.appendChild(common.preBlock(r.lines.join('\n'), 'mos-log'));
		}

		function refresh() {
			var t = fType.value;
			curType = t;
			// 只发送当前过滤条件，空字符串由后端按默认处理 / send explicit values for strict rpcd args
			callRead(t, parseInt(fLines.value, 10) || 200, fFilter.value, fLevel.value).then(function(r) {
				curData = r;
				renderData(r);
			}).catch(function(e) {
				while (viewBox.firstChild) viewBox.removeChild(viewBox.firstChild);
				while (loadError.firstChild) loadError.removeChild(loadError.firstChild);
				loadError.appendChild(E('div', { 'class': 'mos-err' }, common.errMsg(e)));
				loadError.appendChild(common.button(_('Retry'), 'cbi-button-neutral', refresh));
			});
		}

		fType.addEventListener('change', refresh);
		fLines.addEventListener('change', refresh);
		fLevel.addEventListener('change', refresh);
		fFilter.addEventListener('keydown', function(ev) { if (ev.key === 'Enter') refresh(); });

		var toolbar = E('div', { 'class': 'mos-toolbar' }, [
			fType, fLines, fLevel, fFilter,
			common.button(_('Refresh'), 'cbi-button-action', refresh),
			common.button(_('Export'), 'cbi-button-neutral', function() {
				callExport(fType.value, fFilter.value, fLevel.value).then(function(r) {
					if (!r || r.ok === false) { common.notify((r && r.error) || _('Export failed'), 'error'); return; }
					var blob = new Blob([r.content || ''], { type: 'text/plain' });
					var a = E('a', { 'href': URL.createObjectURL(blob), 'download': r.filename || 'mosdns.log' });
					document.body.appendChild(a);
					a.click();
					setTimeout(function() { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
					if (r.truncated) common.notify(_('Export was truncated to the last 1 MiB.'), 'warning');
				}).catch(common.notifyError);
			}),
			common.button(_('Clear'), 'cbi-button-remove', function() {
				var txt = fType.value === 'query' ? _('Query logs are stored in the main service log. Clearing will remove the whole service log file, not only query lines. Continue?') : _('Delete all lines of the service log file?');
				if (!window.confirm(txt)) return;
				common.run(callClear(fType.value), _('Log cleared')).then(function(r) { if (r) refresh(); });
			})
		]);
		page.appendChild(toolbar);
		page.appendChild(info);
		page.appendChild(loadError);
		page.appendChild(viewBox);
		renderData(curData);
		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
