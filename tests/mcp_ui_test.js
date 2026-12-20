'use strict';
// SPDX-License-Identifier: MITNC-1.0
// [意图] 纯 Node 的 LuCI 视图逻辑测试：验证 MCP 开关按 framework.available 显隐、
// 轮询后动态出现/消失，以及未安装 MCP 时保存不会调用 mcp_set_enabled。
// [Intent] Pure Node test for the LuCI view logic: visibility of the MCP switch,
// dynamic show/hide after polling, and no mcp_set_enabled call when MCP is absent.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Node {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.id = '';
    this.className = '';
    this.checked = false;
    this.value = '';
    this.text = '';
    this.label = '';
    this.onclick = null;
    this.textContent = '';
    this.listeners = {};
    const self = this;
    this.classList = {
      add(c) { const p = self.className ? self.className.split(/\s+/) : []; if (p.indexOf(c) < 0) p.push(c); self.className = p.join(' '); },
      remove(c) { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains(c) { return self.className.split(/\s+/).indexOf(c) >= 0; }
    };
  }
  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  click() {
    if (this.onclick) this.onclick();
    (this.listeners.click || []).forEach((fn) => fn());
  }
  get firstChild() { return this.children[0] || null; }
  appendChild(n) {
    if (n.parentNode) n.parentNode.removeChild(n);
    n.parentNode = this;
    this.children.push(n);
    return n;
  }
  removeChild(n) {
    const i = this.children.indexOf(n);
    if (i >= 0) { this.children.splice(i, 1); n.parentNode = null; }
    return n;
  }
}

function E(tag, attrs, children) {
  const n = new Node(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      n.attrs[k] = v;
      if (k === 'id') n.id = v;
      else if (k === 'class') n.className = v;
      else if (k === 'checked') n.checked = !!v;
      else if (k === 'value') n.value = v;
    }
  }
  const add = (c) => {
    if (c == null) return;
    if (Array.isArray(c)) { c.forEach(add); return; }
    if (typeof c === 'string') { const t = new Node('#text'); t.text = c; n.appendChild(t); return; }
    n.appendChild(c);
  };
  add(children);
  return n;
}

function walk(n, fn) {
  fn(n);
  n.children.forEach((c) => walk(c, fn));
}
function findById(root, id) {
  let hit = null;
  walk(root, (n) => { if (!hit && n.id === id) hit = n; });
  return hit;
}
function findByLabel(root, label) {
  let hit = null;
  walk(root, (n) => { if (!hit && n.label === label) hit = n; });
  return hit;
}
function tick() { return new Promise((r) => setTimeout(r, 0)); }

async function main() {
  const viewPath = path.join(__dirname, '..', 'htdocs', 'luci-static', 'resources', 'view', 'mosdns', 'config.js');
  const code = fs.readFileSync(viewPath, 'utf8');
  const calls = [];
  const polls = [];
  let status = { ok: true, enabled: false, framework: { available: false }, staged: {}, deployed: {} };
  let configUpdateCount = 0;
  let coreConfigUpdateCount = 0;
  let coreCheckResult = { ok: false };
  let coreUpdateCalls = 0;
  let confirmCalls = [];
  const rpc = {
    declare(opts) {
      return function() {
        const args = Array.prototype.slice.call(arguments);
        calls.push({ method: opts.method, args });
        if (opts.method === 'config_get') {
          return Promise.resolve({ ok: true, config: {
            main: { '.type': 'main', '.name': 'main' }, cache: { '.type': 'cache', '.name': 'cache' },
            ecs: { '.type': 'ecs', '.name': 'ecs' }, hosts: { '.type': 'hosts', '.name': 'hosts' },
            geo: { '.type': 'geo', '.name': 'geo' }, mcp: { '.type': 'mcp', '.name': 'mcp', enabled: '0' }
          } });
        }
        if (opts.method === 'backups_list') return Promise.resolve({ ok: true, yaml_backups: [], uci_backups: [] });
        if (opts.method === 'mcp_status') return Promise.resolve(status);
        if (opts.method === 'config_update') { configUpdateCount++; return Promise.resolve({ ok: true }); }
        if (opts.method === 'core_status') return Promise.resolve({ ok: true, state: 'idle', running: false });
        if (opts.method === 'core_check') return Promise.resolve(coreCheckResult);
        if (opts.method === 'core_config_update') { coreConfigUpdateCount++; return Promise.resolve({ ok: true }); }
        if (opts.method === 'core_update') { coreUpdateCalls++; return Promise.resolve({ ok: true, started: true, status: { state: 'starting', running: true } }); }
        if (opts.method === 'config_apply') return Promise.resolve({ ok: true });
        if (opts.method === 'mcp_set_enabled') {
          const enabled = !!args[0];
          status = { ok: true, enabled: enabled, framework: { available: true }, staged: {}, deployed: { plugin: enabled, hints: enabled }, ready: enabled };
          return Promise.resolve({ ok: true, mcp: status });
        }
        return Promise.resolve({ ok: true });
      };
    }
  };
  const common = {
    loadCss() {}, notify() {}, notifyError() {}, reload() {},
    fieldRow(label, node) { const n = E('div', { 'class': 'row' }); n.label = label; if (node) n.appendChild(node); return n; },
    checkbox(id, checked, label) { const n = E('input', { id: id, type: 'checkbox', checked: !!checked }); n.label = label || ''; return n; },
    textInput(id, value) { return E('input', { id: id, value: value || '' }); },
    numberInput(id, value) { return E('input', { id: id, value: value || '' }); },
    selectInput(id, options, value) { const n = E('select', { id: id }); n.value = value || ''; return n; },
    textarea(id, value) { const n = E('textarea', { id: id }); n.value = value || ''; return n; },
    button(label, cls, fn) { const n = E('button', { 'class': cls }); n.label = label; n.onclick = fn; return n; },
    preBlock(text) { const n = E('pre'); n.text = text || ''; return n; },
    run(p) { return Promise.resolve(p); }
  };
  const ctx = {
    view: { extend(x) { return x; } }, rpc, ui: {}, common, E,
    _: (s) => s, L: { poll: { add(fn, ival) { polls.push(fn); return true; } } },
    window: { confirm: (msg) => { confirmCalls.push(msg); return true; } }, setTimeout, console, Promise, Error, JSON, Math, Array, Object, String, Number, Boolean
  };
  const polyfill = "if (!''.constructor.prototype.format) { ''.constructor.prototype.format = function() { var a = arguments; return String(this).replace(/%s/g, function() { return a.length ? a[0] : ''; }); }; }\n";
  const mod = vm.runInNewContext('(function(){' + polyfill + code + '\n})()', ctx);

  // Scenario A: MCP absent -> card is not mounted; Save never calls mcp_set_enabled.
  status = { ok: true, enabled: true, framework: { available: false }, staged: {}, deployed: {} };
  let data = await mod.load();
  let page = mod.render(data);
  if (findById(page, 'mos-mcp-enabled')) throw new Error('MCP switch must be hidden when framework is unavailable');
  findByLabel(page, 'Save').onclick();
  await tick(); await tick();
  if (calls.some((c) => c.method === 'mcp_set_enabled')) throw new Error('mcp_set_enabled must not be called when MCP is unavailable');
  if (configUpdateCount !== 5) throw new Error('expected 5 config_update calls, got ' + configUpdateCount);
  if (coreConfigUpdateCount < 1) throw new Error('expected core_config_update on save');
  console.log('scenario A: absent -> hidden, save skipped MCP: OK');

  // Scenario B: poll changes availability -> switch appears; unavailable again -> disappears.
  status = { ok: true, enabled: false, framework: { available: false }, staged: {}, deployed: {} };
  data = await mod.load();
  page = mod.render(data);
  const pollFn = polls[polls.length - 1];
  status = { ok: true, enabled: true, framework: { available: true }, staged: {}, deployed: { plugin: true, hints: true }, ready: true };
  await pollFn();
  let box = findById(page, 'mos-mcp-enabled');
  if (!box || box.checked !== true) throw new Error('MCP switch must appear checked after MCP is installed');
  status = { ok: true, enabled: true, framework: { available: false }, staged: {}, deployed: {} };
  await pollFn();
  if (findById(page, 'mos-mcp-enabled')) throw new Error('MCP switch must disappear after MCP is removed');
  status = { ok: true, enabled: true, framework: { available: true }, staged: {}, deployed: { plugin: true, hints: true }, ready: true };
  await pollFn();
  box = findById(page, 'mos-mcp-enabled');
  if (!box || box.checked !== true) throw new Error('MCP switch must reappear after MCP is reinstalled');
  console.log('scenario B: poll show/hide/reappear: OK');

  // Scenario C: MCP available -> toggling and saving calls mcp_set_enabled(true).
  status = { ok: true, enabled: false, framework: { available: true }, staged: {}, deployed: { plugin: false, hints: false } };
  calls.length = 0; configUpdateCount = 0;
  data = await mod.load();
  page = mod.render(data);
  box = findById(page, 'mos-mcp-enabled');
  if (!box) throw new Error('MCP switch must be visible when framework is available');
  box.checked = true;
  findByLabel(page, 'Save').onclick();
  await tick(); await tick(); await tick();
  const setCall = calls.find((c) => c.method === 'mcp_set_enabled');
  if (!setCall || setCall.args[0] !== true) throw new Error('expected mcp_set_enabled(true), calls=' + JSON.stringify(calls));
  console.log('scenario C: toggle/save triggers mcp_set_enabled(true): OK');

  // Scenario D: core check success shows versions and the update action; check failure stays silent.
  coreCheckResult = { ok: true, local: 'v5.3.3', online: 'v5.3.4', update_available: true };
  calls.length = 0; confirmCalls.length = 0; coreUpdateCalls = 0;
  data = await mod.load();
  page = mod.render(data);
  await tick(); await tick();
  let coreUpdate = findByLabel(page, 'Update core version');
  if (!coreUpdate) throw new Error('Update core version button must appear when a newer core is available');
  coreUpdate.click();
  await tick(); await tick();
  if (coreUpdateCalls !== 1) throw new Error('expected core_update call, got ' + coreUpdateCalls);
  if (!confirmCalls.length) throw new Error('core update must ask for confirmation');
  console.log('scenario D: core check / update action: OK');
  coreCheckResult = { ok: false };
  calls.length = 0;
  data = await mod.load();
  page = mod.render(data);
  await tick(); await tick();
  if (findByLabel(page, 'Update core version')) throw new Error('core update button must stay hidden when version check fails');
  console.log('scenario E: core check failure is silent: OK');
  console.log('all UI tests passed');
}

main().catch((e) => { console.error(e.stack || e); process.exit(1); });
