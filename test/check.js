// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The whole suite, with no dependencies: node test/check.js
 *
 * This release of Agent Plus only depends on Agent Tower and logs one line when it starts. The checks are that the
 * manifest says so, that activation changes nothing on disk, in VS Code's state or in the settings, shows nothing,
 * and does the same when run again, and that the package holds only what the extension needs.
 */
const crypto = require('crypto');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
let passed = 0, failures = 0;
const ok = (msg) => { passed++; console.log('  ok    ' + msg); };
const bad = (msg) => { failures++; console.log('  FAIL  ' + msg); };
const eq = (got, want, msg) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok(msg); else bad(`${msg}: got ${g}, want ${w}`);
};
const part = (name) => console.log(`\n\u2500\u2500 ${name}`);

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-plus-check-')));
const home = path.join(scratch, 'home');
process.env.HOME = process.env.USERPROFILE = home;
process.env.AGENT_WORK_PLAN_HOME = path.join(home, '.agent-work-plan');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const earlier = JSON.parse(fs.readFileSync(path.join(__dirname, 'v1.27.0-settings.json'), 'utf8'));

function manifest() {
  part('manifest');
  eq([pkg.publisher, pkg.name, pkg.displayName], ['xnervwang', 'agent-plus', 'Agent Plus'], 'the id and the display name are unchanged');
  eq(pkg.extensionDependencies, ['xnervwang.agent-tower'], 'Agent Tower is the only dependency');
  eq(pkg.extensionPack, undefined, 'no extension pack');
  eq(Object.prototype.hasOwnProperty.call(pkg, 'agentTower'), false, 'no agentTower entry');
  eq(pkg.agentPlus, { sourceIds: 2 }, 'agentPlus keeps only sourceIds 2, which OpenCode Agent Plus reads');
  eq(pkg.activationEvents, ['onStartupFinished'], 'activates on startup finished only');
  eq(Object.keys(pkg.contributes || {}), ['configuration'], 'contributes only configuration');
  eq(pkg.main, './extension.js', 'main is extension.js');
  eq(fs.existsSync(path.join(root, 'extension.js')), true, 'extension.js exists');
  eq(pkg.scripts, undefined, 'no scripts, so no uninstall hook');
  const conf = pkg.contributes.configuration;
  eq(conf.title, earlier.title, 'the settings title is unchanged');
  eq(Object.keys(conf.properties), Object.keys(earlier.properties), 'the same settings, in the same order, as 1.27.0');
  for (const [key, want] of Object.entries(earlier.properties)) {
    const got = conf.properties[key] || {};
    const same = Object.keys(want).every((f) => JSON.stringify(got[f]) === JSON.stringify(want[f]))
      && ['type', 'scope', 'enum', 'default', 'minimum', 'maximum'].every((f) => (f in want) === (f in got));
    if (same) ok(`${key}: type, scope, values and default as in 1.27.0`);
    else bad(`${key}: ${JSON.stringify(got)} differs from 1.27.0's ${JSON.stringify(want)}`);
  }
}

/* What an earlier release, the official extensions, the old extensions and Agent Tower leave on a machine. */
function plant() {
  const files = {
    [`${home}/.agent-work-plan/session-list/0123456789abcdef.json`]: '{"format":1,"groups":[{"id":"g1","name":"Group"}]}\n',
    [`${home}/.agent-work-plan/answers/a1.json`]: '{"format":1}\n',
    [`${home}/.agent-work-plan/messages/pairs.json`]: '{"format":1,"max":5,"pairs":{}}\n',
    [`${home}/.agent-work-plan/attention/w1.json`]: '{"format":1}\n',
    [`${home}/.agent-work-plan/open/r1.json`]: '{"format":1}\n',
    [`${home}/.agent-work-plan/asked/1.96.0`]: '',
    [`${home}/.agent-work-plan/webview-limit.lock`]: '{"holder":"w1"}\n',
    [`${home}/.agent-work-plan/source-ids.json`]: '{"format":1,"opencode":"opencode","at":1}\n',
    [`${home}/.agent-plus/switch.json`]: '{"format":1,"claude":"legacy"}\n',
    [`${home}/.claude/settings.json`]: '{"enabledPlugins":{"agent-work-plan@claude-code-plus":true,"agent-work-plan@agent-tower":true},'
      + '"extraKnownMarketplaces":{"claude-code-plus":{},"agent-tower":{}}}\n',
    [`${home}/.claude/plugins/installed_plugins.json`]: '{"plugins":{"agent-work-plan@agent-tower":[{}]}}\n',
    [`${home}/.claude/plugins/data/agent-work-plan-agent-tower/plans/p.json`]: '{"rows":[]}\n',
    [`${home}/.codex/config.toml`]: '[plugins."agent-work-plan@codex-plus"]\nenabled = true\n',
    [`${home}/.agent-tower/run/host.log`]: 'started\n',
    [`${scratch}/user/globalStorage/xnervwang.agent-plus/conversation-icons/a.svg`]: '<svg/>\n',
    [`${scratch}/user/globalStorage/xnervwang.agent-tower/x.json`]: '{}\n',
    [`${scratch}/app/out/vs/workbench/contrib/webview/browser/pre/service-worker.js`]: 'a,maxActiveHostResourceResponseBodies=1000000,b\n',
    [`${scratch}/app/out/vs/workbench/contrib/webview/browser/pre/service-worker.js.agent-work-plan.backup.k1`]: 'a,maxActiveHostResourceResponseBodies=32,b\n',
    [`${scratch}/app/out/vs/workbench/contrib/webview/browser/pre/service-worker.js.agent-work-plan.lock`]: 'k1\n',
    [`${scratch}/app/product.json`]: '{"commit":"c0ffee"}\n',
  };
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  fs.symlinkSync(path.join(home, '.agent-work-plan'), path.join(home, 'link-to-shared'));
}

/* Every entry under the scratch folder: its kind, mode, size, modification time and the hash of a file's bytes. */
function snapshot(dir = scratch, out = {}) {
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const st = fs.lstatSync(p);
    const rel = path.relative(scratch, p);
    if (st.isSymbolicLink()) out[rel] = `link ${fs.readlinkSync(p)}`;
    else if (st.isDirectory()) { out[rel] = `dir ${st.mode} ${st.mtimeMs}`; snapshot(p, out); }
    else out[rel] = `file ${st.mode} ${st.size} ${st.mtimeMs} ${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}`;
  }
  return out;
}

/* A stand-in for the vscode module that counts every call that would show, change or store something. */
function fakeVscode(calls) {
  const count = (name, value) => (...args) => { calls.push([name, args.length]); return value; };
  const lines = [];
  const vscode = {
    lines,
    window: {
      createOutputChannel: (name) => { calls.push(['createOutputChannel', name]); return { appendLine: (l) => lines.push([name, l]), append: (l) => lines.push([name, l]), show: count('channel.show'), dispose() {} }; },
      showInformationMessage: count('showInformationMessage', Promise.resolve()),
      showWarningMessage: count('showWarningMessage', Promise.resolve()),
      showErrorMessage: count('showErrorMessage', Promise.resolve()),
      showQuickPick: count('showQuickPick', Promise.resolve()),
      showInputBox: count('showInputBox', Promise.resolve()),
      createQuickPick: count('createQuickPick'),
      createStatusBarItem: count('createStatusBarItem'),
      createWebviewPanel: count('createWebviewPanel'),
      registerWebviewViewProvider: count('registerWebviewViewProvider'),
      registerTreeDataProvider: count('registerTreeDataProvider'),
      withProgress: count('withProgress', Promise.resolve()),
    },
    commands: { executeCommand: count('executeCommand', Promise.resolve()), registerCommand: count('registerCommand', { dispose() {} }) },
    workspace: {
      getConfiguration: () => ({ get: (k, d) => d, inspect: () => undefined, update: count('configuration.update', Promise.resolve()), has: () => false }),
      fs: new Proxy({}, { get: (_, name) => count(`workspace.fs.${String(name)}`, Promise.resolve()) }),
      onDidChangeConfiguration: count('onDidChangeConfiguration', { dispose() {} }),
      onDidGrantWorkspaceTrust: count('onDidGrantWorkspaceTrust', { dispose() {} }),
      isTrusted: true,
    },
    extensions: { all: [], getExtension: count('getExtension') },
    env: { appRoot: path.join(scratch, 'app'), uriScheme: 'vscode', remoteName: undefined },
    Uri: { file: (p) => ({ fsPath: p, path: p, scheme: 'file' }) },
  };
  return vscode;
}

const memento = (calls, name) => ({ get: (k, d) => d, keys: () => [], update: (...a) => { calls.push([`${name}.update`, a.length]); return Promise.resolve(); }, setKeysForSync: (...a) => { calls.push([`${name}.setKeysForSync`, a.length]); } });

function context(calls) {
  const storage = path.join(scratch, 'user', 'globalStorage', 'xnervwang.agent-plus');
  return {
    subscriptions: [],
    extension: { id: 'xnervwang.agent-plus', packageJSON: pkg, extensionPath: root },
    extensionPath: root,
    globalState: memento(calls, 'globalState'),
    workspaceState: memento(calls, 'workspaceState'),
    globalStorageUri: { fsPath: storage, path: storage, scheme: 'file' },
    globalStoragePath: storage,
    storageUri: undefined,
    logUri: { fsPath: path.join(scratch, 'logs'), scheme: 'file' },
    secrets: { get: () => Promise.resolve(undefined), store: (...a) => { calls.push(['secrets.store', a.length]); return Promise.resolve(); }, delete: (...a) => { calls.push(['secrets.delete', a.length]); return Promise.resolve(); } },
    environmentVariableCollection: new Proxy({}, { get: (_, n) => (...a) => { calls.push([`env.${String(n)}`, a.length]); } }),
  };
}

/* Wraps every fs call that writes, renames, removes or changes a file, so that a call made while activating is
   counted even when it changes nothing in the end. */
function watchWrites(calls) {
  const names = ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'rename', 'renameSync', 'unlink', 'unlinkSync',
    'rm', 'rmSync', 'rmdir', 'rmdirSync', 'mkdir', 'mkdirSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync', 'symlink', 'symlinkSync',
    'chmod', 'chmodSync', 'utimes', 'utimesSync', 'truncate', 'truncateSync', 'open', 'openSync', 'createWriteStream', 'link', 'linkSync'];
  const saved = [];
  const wrap = (obj, label) => {
    for (const n of names) {
      if (typeof obj[n] !== 'function') continue;
      const orig = obj[n];
      saved.push([obj, n, orig]);
      obj[n] = function (...a) { calls.push([`${label}.${n}`, String(a[0])]); return orig.apply(this, a); };
    }
  };
  wrap(fs, 'fs');
  wrap(fs.promises, 'fs.promises');
  return () => { for (const [obj, n, orig] of saved) obj[n] = orig; };
}

function activation() {
  part('activation');
  plant();
  const before = snapshot();
  const calls = [];
  const vscode = fakeVscode(calls);
  const load = Module._load;
  Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };
  let results = [];
  const unwatch = watchWrites(calls);
  try {
    delete require.cache[require.resolve(path.join(root, 'extension.js'))];
    const ext = require(path.join(root, 'extension.js'));
    for (let i = 0; i < 2; i++) {
      try { results.push({ api: ext.activate(context(calls)) }); } catch (e) { results.push({ error: e }); }
    }
    try { ext.deactivate(); } catch (e) { results.push({ error: e }); }
  } finally {
    unwatch();
    Module._load = load;
  }
  const errors = results.filter((r) => r.error);
  eq(errors.map((r) => String(r.error && r.error.message)), [], 'activating twice, and deactivating, throws nothing');
  const after = snapshot();
  const changed = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);
  eq(changed, [], 'no file or folder under the home folder, VS Code\'s storage or VS Code\'s app changed (bytes, size, mode, time)');
  const loud = calls.filter(([n]) => n !== 'createOutputChannel');
  eq(loud, [], 'no notice, command, setting, memento, workspace.fs or fs write was called');
  eq(calls.filter(([n]) => n === 'createOutputChannel').map(([, name]) => name), ['Agent Plus', 'Agent Plus'], 'each activation opens its own Agent Plus output channel');
  const said = vscode.lines.map(([, l]) => l);
  eq(said.length, 2, 'each activation writes one line');
  eq(said.every((l) => /Agent Tower/.test(l)), true, 'the line says Agent Plus is part of Agent Tower');
  for (const [i, r] of results.entries()) {
    const core = r.api && r.api.agentPlus;
    if (!core || typeof core.registerSource !== 'function') { bad(`activation ${i + 1}: no agentPlus interface returned`); continue; }
    let answer;
    try { answer = core.registerSource({ id: 'claude', dispose() {} }); } catch (e) { answer = { thrown: e.message }; }
    eq([answer.accepted, answer.code, answer.registration], [false, 'retired', null], `activation ${i + 1}: a registration is refused, with code retired`);
    eq(typeof answer.reason === 'string' && /Agent Tower/.test(answer.reason), true, `activation ${i + 1}: the refusal names Agent Tower`);
    eq(core.version, pkg.version, `activation ${i + 1}: the interface reports this release's version`);
    eq(Object.isFrozen(core), true, `activation ${i + 1}: the interface cannot be changed by a caller`);
  }
}

function packaging() {
  part('packaging');
  const pack = require(path.join(root, 'build', 'pack-vsix.js'));
  const dir = fs.mkdtempSync(path.join(scratch, 'stage-'));
  pack.stage(root, dir, pack.listedIn(root));
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(path.relative(path.join(dir, 'extension'), p).split(path.sep).join('/')); } };
  walk(path.join(dir, 'extension'));
  eq(files.sort(), ['LICENSE.txt', 'README.md', 'extension.js', 'images/icon.png', 'package.json'], 'build/pack.sh packs only the manifest, the entry, the icon, the README and the licence');
  const rules = pack.ignoreRules(root);
  const left = ['test/check.js', 'build/pack.sh', '.github/workflows/check.yml', '.gitignore', 'x.vsix'].filter((f) => !pack.ignored(rules, f));
  eq(left, [], '.vscodeignore leaves the tests, the build scripts and the workflows out of the package vsce builds');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  eq(/https?:\/\/\S+/.test(readme.replace(/\]\([^)]*\)/g, '')), false, 'the README has no bare URL');
  eq(/[\u2018\u2019\u201c\u201d]/.test(readme + pkg.description), false, 'the README and the description use straight quotes');
}

for (const f of [manifest, activation, packaging]) {
  try { f(); } catch (e) { bad(`${f.name} threw: ${(e && e.stack) || e}`); }
}
try { fs.rmSync(scratch, { recursive: true, force: true }); } catch (_) { /* left for the OS */ }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
