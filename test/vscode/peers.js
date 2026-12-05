// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Usage: node test/vscode/peers.js <Agent Plus .vsix> [--claude-code <module>] [--codex <module>] [--opencode-plus <module>]
 *                                  [--cells <regex>] [--out <dir>] [--vscode <executable>] [--local] [--look]
 *
 * Messages between conversations of the three agents, in one VS Code window with Agent Plus installed from its .vsix
 * and, for each agent, what that agent's module installs and starts (peers/README.md says what a module gives). Each
 * agent opens two conversations. The first of each sends a message to the second of every agent, its own included, and
 * the runner checks what the receiving conversation shows and what Agent Plus's attention file says of the turn it
 * started. Three cells more: a receiver that bypasses permission prompts gets the message in its input box
 * only, a supervisor's message is drawn as one, and with agentPlus.messages.maxInARow at 1 the second message in a row
 * is refused. Five cells have a conversation supervise a conversation of another agent: the user's tick makes it the
 * lead, it passes a message on for the user, peeks at the reply, is told when the user types in the conversation
 * directly, when a row of its plan asks the user something and when it waits on a permission prompt, and takes the
 * conversation off its list and back (peers/README.md, "Supervisors of other agents"); Claude Code Plus's window carries
 * out what such a supervisor asks.
 *
 * An agent whose module is not given, by its flag or its AGENT_PLUS_PEER_* variable, is played by its stand-in in
 * peers/. --cells (or AGENT_PLUS_PEER_CELLS) runs only the cells whose names match. The results go to <out>/peers.md
 * and <out>/peers.json; with --look each cell also saves a picture listed in <out>/look.json, for review with LOOK.md.
 *
 * HOME and VS Code's folders point into a new folder under RUNNER_TEMP or the system's temporary folder, as in run.js,
 * removed at the end unless --out lies inside it, CI is set or AGENT_PLUS_UI_KEEP is. The run refuses to start outside
 * CI without --local. It sets agentPlus.webviewRequestLimit to leave, so a VS Code given with --vscode is not changed.
 *
 * Needs @vscode/test-electron and playwright-core where node finds them, and on Linux a display (xvfb-run).
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const win = require('./lib/window');
const pixels = require('./lib/pixels');
const { barCss, SUPERVISOR_BAR } = require('./peers/colours');

const { until, sleep } = win;
const HERE = __dirname;
const AGENTS = [
  { id: 'claude-code', label: 'Claude Code', flag: '--claude-code', env: 'AGENT_PLUS_PEER_CLAUDE_CODE' },
  { id: 'codex', label: 'Codex', flag: '--codex', env: 'AGENT_PLUS_PEER_CODEX' },
  { id: 'opencode-plus', label: 'OpenCode', flag: '--opencode-plus', env: 'AGENT_PLUS_PEER_OPENCODE_PLUS' },
];
const NATIVE = 'claude-code-send-message';
const MEMBERS = ['extensions', 'start', 'settings', 'stop', 'open', 'send', 'lastReceived', 'draft', 'setInbound'];
/* The cells where another agent's conversation supervises: [supervisor's agent, looked-after conversation's agent], and
   which conversation of each agent is looked after. The supervisors are conversations of their own, opened for these
   cells, so that none is on another's list. */
const SUPERVISES = [['codex', 'claude-code'], ['codex', 'opencode-plus'], ['opencode-plus', 'codex'], ['opencode-plus', 'claude-code'], ['claude-code', 'codex']];
const LOOKED_AFTER = { 'claude-code': 'A', codex: 'B', 'opencode-plus': 'B' };
const SUPERVISOR_MEMBERS = ['manage', 'relay', 'peek', 'lastNotice'];
/* What a looked-after conversation's module gives for the permission prompt part of a cell. */
const WAIT_MEMBERS = ['waitOnPermission', 'endPermission'];
/* Claude Code Plus's words in a notice for a conversation that waits on a permission prompt: for another agent's
   conversation (src/steward-view.js otherWait there), and for a Claude Code conversation. */
const ONLY_USER = 'only the user can answer it there';
const CLAUDE_PROMPT = 'answer to a permission prompt';
/* The Supervisor panel of Claude Code Plus; with it closed, a Claude Code supervisor is not told of a Claude Code
   conversation it leads that waits on a permission prompt. */
const SUPERVISOR_VIEW = 'workbench.view.extension.claudeCodePlusSteward';
/* The core features the cells need (docs/protocol.md, "Supervisors in any agent"). */
const SUPERVISOR_FEATURES = ['supervise', 'confirmRequest'];
const NOTICE = 'Supervisor notice from ';
/* Claude Code Plus takes a change of its list from such a supervisor only within this time of the user's last message
   in the supervisor conversation. */
const SAID_MS = 30 * 60000;
/* A little longer than Claude Code Plus takes between two looks at the conversations its supervisors lead
   (WORK_CHECK_MS in its src/steward-view.js). */
const SETTLE_MS = 20000;
/* Two of Claude Code Plus's looks at the conversations (REFRESH_MS in its src/steward-view.js) and a second more. */
const LOOK_MS = 11000;
/* How long the permission prompt step waits for its notice: 90 seconds, and the minute Claude Code Plus leaves between
   two notices to one supervisor (NOTICE_GAP_MS). A notice that the plan's question went away can come just before the
   prompt and start that minute. */
const PROMPT_NOTICE_MS = 150000;
/* The title colours the senders get before the cells, by agent and conversation; the others have none, so that both
   kinds of bar are checked. */
const COLOURS = { 'claude-code A': 'purple', 'opencode-plus A': 'orange', 'claude-code B': 'cyan' };
const SCALE = 2;
/* The smallest window, in CSS pixels, the cells run in. The agents' own window tests draw theirs at 1600 x 1000; in a
   much smaller one an agent's page in the editor can be as narrow as its side bar's, which a module tells it apart by. */
const MIN_WINDOW = [1280, 800];
const NO_PROXY_TO = 'http://127.0.0.1:9';
const ASK_TOKEN = 'Some features add text to the agent\'s context and use tokens.';
const CORE = 'const core = vscode.extensions.getExtension("xnervwang.agent-plus").exports.agentPlus;';
const USAGE = 'usage: node test/vscode/peers.js <Agent Plus .vsix> [--claude-code <module>] [--codex <module>] [--opencode-plus <module>] '
  + '[--cells <regex>] [--out <dir>] [--vscode <executable>] [--local] [--look]';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return ''; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const OUT = flag('--out');
const VSCODE = flag('--vscode');
const CELLS = flag('--cells') || process.env.AGENT_PLUS_PEER_CELLS || '';
const GIVEN = Object.fromEntries(AGENTS.map((a) => [a.id, flag(a.flag) || process.env[a.env] || '']));
const LOCAL = has('--local');
const LOOK = has('--look');
const VSIX = args[0] ? path.resolve(args[0]) : '';

/* As in run.js: the environment for VS Code and what it starts, with HOME in the temporary root. */
function cleanEnv(root, extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(VSCODE_|ELECTRON_|AGENT_WORK_PLAN_|CLAUDE|ANTHROPIC_|AWS_|OTEL_|XDG_|CODEX_|OPENCODE_)/.test(k) || k === 'LD_LIBRARY_PATH') delete env[k];
  const home = path.join(root, 'home');
  Object.assign(env, { HOME: home }, extra);
  if (process.platform === 'win32') Object.assign(env, { USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') });
  if (process.platform === 'linux') Object.assign(env, { XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local', 'share'), XDG_RUNTIME_DIR: path.join(root, 'run') });
  return env;
}
const profileOf = (root) => ({ exts: path.join(root, 'exts'), user: path.join(root, 'user'), folder: path.join(root, 'ws'), control: path.join(root, 'ctl'),
  home: path.join(root, 'home'), shared: path.join(root, 'home', '.agent-work-plan') });
function cli(te, exe) {
  const tool = te.resolveCliArgsFromVSCodeExecutablePath(exe, { reuseMachineInstall: true })[0];
  return (argv, env) => {
    const shell = process.platform === 'win32';
    const r = cp.spawnSync(shell ? `"${tool}"` : tool, shell ? argv.map((a) => `"${a}"`) : argv, { env, encoding: 'utf8', shell, maxBuffer: 64 << 20 });
    return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
  };
}
/* `thunk()`'s value, or an error naming `what` once `ms` pass. */
function within(thunk, ms, what) {
  let t = null;
  return Promise.race([Promise.resolve().then(thunk),
    new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what} gave no answer in ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t));
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } };
const walk = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).flatMap((n) => (n.isDirectory() ? walk(path.join(d, n.name)) : [path.join(d, n.name)])); } catch (_) { return []; } };

/* Each agent with its module: the one given, or its stand-in. */
function loadAgents() {
  return AGENTS.map((a) => {
    const file = path.resolve(GIVEN[a.id] || path.join(HERE, 'peers', `${a.id}.js`));
    const m = require(file);
    const missing = MEMBERS.filter((k) => typeof (m && m[k]) !== 'function');
    if (missing.length) throw new Error(`the ${a.label} module ${file} does not give ${missing.join(', ')}`);
    return Object.assign({}, a, { file, m, standIn: m.standIn === true, handle: null, started: false, convs: {} });
  });
}

let passed = 0, failed = 0;
const check = (cond, what, detail) => {
  if (cond) { passed++; console.log(`  ok    ${what}`); return true; }
  failed++;
  console.log(`  FAIL  ${what}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  return false;
};

async function main() {
  if (!VSIX || !fs.existsSync(VSIX)) throw new Error(USAGE);
  if (process.env.CI !== 'true' && !LOCAL) throw new Error('runs only where CI=true, or with --local: it starts VS Code and installs extensions');
  const te = require('@vscode/test-electron');
  const playwright = require('playwright-core');
  const agents = loadAgents();
  for (const a of agents) console.log(`${a.label}: ${a.standIn ? 'stand-in' : 'module'} ${a.file}`);

  const root = fs.realpathSync(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'awp-peers-')));
  const out = path.resolve(OUT || path.join(root, 'out'));
  const p = profileOf(root);
  for (const d of [p.exts, p.user, p.folder, p.control, p.home, out]) fs.mkdirSync(d, { recursive: true });
  for (const v of Object.values(cleanEnv(root))) if (typeof v === 'string' && v.startsWith(p.home + path.sep)) fs.mkdirSync(v, { recursive: true });
  if (process.platform === 'linux') fs.mkdirSync(path.join(root, 'run'), { recursive: true, mode: 0o700 });
  console.log(`temporary root ${root}; results in ${out}`);

  const exe = VSCODE ? path.resolve(VSCODE) : await te.downloadAndUnzipVSCode({ version: 'stable', cachePath: path.join(root, 'vscode') });
  const code = cli(te, exe);
  const plain = cleanEnv(root);
  const install = (what) => {
    const r = code(['--install-extension', what, `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`], plain);
    console.log(r.out.split('\n').filter((l) => !/DeprecationWarning|trace-deprecation/.test(l)).join('\n'));
    if (r.status !== 0) throw new Error(`installing ${what} failed (${r.status})`);
  };
  install(VSIX);
  /* What every module is given; `out` is a folder for its own logs. */
  const optsOf = (a) => ({ home: p.home, folder: p.folder, out: path.join(out, 'peers', a.id) });
  const dev = [];
  for (const a of agents) {
    fs.mkdirSync(optsOf(a).out, { recursive: true });
    const list = await within(() => a.m.extensions(optsOf(a)), 600000, `${a.label}: extensions()`);
    if (!Array.isArray(list) || !list.every((x) => typeof x === 'string' && x)) throw new Error(`${a.label}: extensions() gave ${JSON.stringify(list)}, not a list of .vsix files, ids or folders`);
    for (const x of list) { if (isDir(x)) dev.push(path.resolve(x)); else install(x); }
  }
  console.log('installed:\n' + code(['--list-extensions', '--show-versions', `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`], plain).out
    + (dev.length ? `\ndevelopment: ${dev.join(', ')}` : ''));

  const results = [];
  try {
    await windowStage({ agents, p, exe, out, playwright, dev, optsOf, root, results });
  } catch (e) {
    check(false, 'the window stage ran to its end', (e && e.stack) || String(e));
  } finally {
    for (const a of agents) {
      if (!a.started) continue;
      try { await within(() => a.m.stop(a.handle), 30000, `${a.label}: stop()`); } catch (e) { console.log(`  note  ${e.message}`); }
    }
  }
  writeResults(agents, results, out);
  const from = path.join(p.user, 'logs');
  if (fs.existsSync(from)) fs.cpSync(from, path.join(out, 'logs'), { recursive: true });
  if (LOOK) fs.copyFileSync(path.join(HERE, '..', '..', 'shared', 'test', 'vscode', 'LOOK.md'), path.join(out, 'LOOK.md'));
  const by = (r) => results.filter((c) => c.result === r).length;
  console.log(`\npeers: ${passed} passed, ${failed} failed; cells ${by('pass')} pass, ${by('fail')} fail, ${by('not run')} not run; table in ${path.join(out, 'peers.md')}`);
  process.exitCode = failed ? 1 : 0;
  if (!out.startsWith(root + path.sep) && process.env.CI !== 'true' && !process.env.AGENT_PLUS_UI_KEEP) {
    fs.rmSync(root, { recursive: true, force: true });
    /* A process the window started can still be exiting and write under HOME once the folder is gone (Codex writes its
       thread-writer lock), so the folder is removed again after a moment. */
    await sleep(5000);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function windowStage({ agents, p, exe, out, playwright, dev, optsOf, root, results }) {
  const shotsDir = path.join(out, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  const settings = {
    'telemetry.telemetryLevel': 'off', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'update.mode': 'none',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false, 'security.workspace.trust.enabled': false, 'window.restoreWindows': 'none',
    'workbench.colorTheme': 'Default Dark Modern', 'chat.disableAIFeatures': true, 'git.enabled': false,
    'http.proxy': NO_PROXY_TO, 'http.proxySupport': 'override', 'http.noProxy': ['127.0.0.1', 'localhost'],
    'window.dialogStyle': 'custom', 'window.newWindowDimensions': 'maximized', 'window.menuStyle': 'custom', 'window.confirmBeforeClose': 'never',
    'breadcrumbs.enabled': false, 'terminal.integrated.hideOnStartup': 'always', 'terminal.integrated.enablePersistentSessions': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    /* Nothing here may ask: the request limit is left as VS Code ships it, and the token mode is chosen. */
    'agentPlus.webviewRequestLimit': 'leave', 'agentPlus.tokenMode': 'all',
  };
  const given = {};
  for (const a of agents) {
    a.handle = await within(() => a.m.start(optsOf(a)), 120000, `${a.label}: start()`);
    a.started = true;
    const s = await within(() => a.m.settings(a.handle), 30000, `${a.label}: settings()`);
    for (const [k, v] of Object.entries(s || {})) {
      if (k in given) throw new Error(`the setting ${k} is given by two modules`);
      given[k] = v;
    }
  }
  fs.writeFileSync(path.join(p.folder, 'notes.txt'), 'A file of the folder the conversations work in.\n');
  fs.mkdirSync(path.join(p.user, 'User'), { recursive: true });
  fs.writeFileSync(path.join(p.user, 'User', 'settings.json'), JSON.stringify(Object.assign(settings, given), null, 2));

  const proxy = { HTTP_PROXY: NO_PROXY_TO, HTTPS_PROXY: NO_PROXY_TO, ALL_PROXY: NO_PROXY_TO, http_proxy: NO_PROXY_TO, https_proxy: NO_PROXY_TO,
    NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
  const w = await win.open({ exe, profile: p, env: cleanEnv(root, proxy), playwright, log: path.join(out, 'vscode-peers.log'), dev,
    args: LOOK ? [`--force-device-scale-factor=${SCALE}`] : [] });
  const { page, call } = w;
  try {
    await w.hostUp();
    const [wide, high] = await page.evaluate(() => [innerWidth, innerHeight]);
    console.log(`window ${wide} x ${high} CSS pixels`);
    if (wide < MIN_WINDOW[0] || high < MIN_WINDOW[1]) {
      throw new Error(`the window is ${wide} x ${high} CSS pixels, smaller than ${MIN_WINDOW.join(' x ')}`
        + (LOOK ? `; --look draws it at scale ${SCALE}, so the screen has to be at least ${MIN_WINDOW[0] * SCALE} x ${MIN_WINDOW[1] * SCALE} (xvfb-run -s '-screen 0 3200x2000x24')` : ''));
    }
    /* No cell uses the side bar, and the agents' pages often share the editor in two groups: Claude Code locks the
       group its tabs are in (claudeCode.lockEditorGroups), so another agent's page opens in a group beside it. */
    await call('await vscode.commands.executeCommand("workbench.action.closeSidebar"); return true;');
    await page.mouse.move(5, 5);
    await cells({ agents, p, out, shotsDir, page, call, results });
  } finally {
    await w.close();
  }
}

async function cells({ agents, p, out, shotsDir, page, call, results }) {
  const exec = (command, ...a) => call(`await vscode.commands.executeCommand(${JSON.stringify(command)}, ...arg); return true;`, a);
  const setting = (key, value) => call(`const i = arg[0].indexOf('.');
    await vscode.workspace.getConfiguration(arg[0].slice(0, i)).update(arg[0].slice(i + 1), arg[1] === null ? undefined : arg[1], vscode.ConfigurationTarget.Global);
    return true;`, [key, value === undefined ? null : value]);
  const clearToasts = async () => { await exec('notifications.clearAll').catch(() => {}); await sleep(300); };
  const toasts = () => page.evaluate(() => [...document.querySelectorAll('.notification-toast')].filter((e) => e.offsetParent !== null)
    .map((e) => ((e.querySelector('.notification-list-item-message') || e).innerText || '').trim()));
  /* The newest report of conversation `key` in the windows' attention files (docs/protocol.md, Notifications). */
  const attentionOf = (key) => {
    const at = key.indexOf(':'), sourceId = key.slice(0, at), sessionId = key.slice(at + 1);
    const dir = path.join(p.shared, 'attention');
    let best = null;
    for (const f of walk(dir).filter((x) => x.endsWith('.json'))) {
      let d = null;
      try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { continue; }
      for (const it of (d && Array.isArray(d.items) ? d.items : [])) {
        if (it.sourceId === sourceId && it.sessionId === sessionId && (!best || (it.lastActiveAt || 0) > (best.lastActiveAt || 0))) best = it;
      }
    }
    return best && { lastActiveAt: best.lastActiveAt || 0, lastUserAt: best.lastUserAt || 0, lastTurnByUser: best.lastTurnByUser !== false, unseen: best.unseen === true };
  };
  const pairsMax = () => { try { return JSON.parse(fs.readFileSync(path.join(p.shared, 'messages', 'pairs.json'), 'utf8')).max; } catch (_) { return null; } };
  /* The colour a bar in `colour` computes to in this theme. */
  const barOf = (colour) => page.evaluate((css) => {
    const e = document.createElement('div');
    e.style.color = css;
    document.querySelector('.monaco-workbench').appendChild(e);
    const c = getComputedStyle(e).color;
    e.remove();
    return c;
  }, barCss(colour));
  /* The fixed purple of a supervisor's own message, for the theme in front (colours.js SUPERVISOR_BAR). */
  const supervisorBar = async () => {
    const kind = await call('return vscode.window.activeColorTheme.kind;');
    return page.evaluate((css) => {
      const e = document.createElement('div');
      e.style.color = css;
      document.querySelector('.monaco-workbench').appendChild(e);
      const c = getComputedStyle(e).color;
      e.remove();
      return c;
    }, kind === 1 || kind === 4 ? SUPERVISOR_BAR.light : SUPERVISOR_BAR.dark);
  };
  const show = async (conv) => { await exec('agentPlus.openConversation', { sourceId: conv.agent.id, sessionId: conv.sessionId, title: conv.title }); await sleep(800); };
  const colourWords = (c) => (c ? `${c}${c === 'cyan' ? ' (the terminal\'s cyan)' : ''}` : 'the grey of description text, as the sender has no title colour');

  /* ── pictures, as ui.js takes them ── */
  const entries = [];
  let previous = null, lookNo = 0;
  const logAt = new Map();
  const newLogLines = () => {
    const lines = [];
    for (const f of walk(path.join(p.user, 'logs')).filter((x) => /(Agent Plus\.log|exthost\.log)$/.test(x))) {
      let text = '';
      try { text = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
      const from = logAt.get(f) || 0;
      logAt.set(f, text.length);
      lines.push(...text.slice(from).split('\n').filter((l) => l.trim()).slice(-40).map((l) => `[${path.basename(f)}] ${l}`));
    }
    return lines;
  };
  const cut = (png, clip) => {
    const img = pixels.decode(png);
    const x0 = Math.round(clip.x * SCALE), y0 = Math.round(clip.y * SCALE);
    const wd = Math.min(img.width - x0, Math.round(clip.width * SCALE)), ht = Math.min(img.height - y0, Math.round(clip.height * SCALE));
    if (wd < 1 || ht < 1) throw new Error('the close view lies outside the screenshot');
    const data = Buffer.alloc(wd * ht * 4);
    for (let y = 0; y < ht; y++) img.data.copy(data, y * wd * 4, ((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + wd) * 4);
    return pixels.encode({ width: wd, height: ht, data });
  };
  /* The whole window, and with --look a close view of `target` and an entry of look.json. */
  const look = async (name, expect, target = page.locator('[id="workbench.parts.editor"]')) => {
    await page.mouse.move(5, 5);
    await clearToasts();
    await sleep(300);
    const n = String(++lookNo).padStart(2, '0');
    const full = `shots/${n}-${name}-full.png`, image = `shots/${n}-${name}.png`;
    const png = await page.screenshot({ animations: 'disabled' }).catch(() => null);
    if (png) fs.writeFileSync(path.join(out, full), png);
    if (!LOOK || !png) return;
    const said = [];
    let made = false;
    try {
      const box = target ? await target.boundingBox() : null;
      if (box) { fs.writeFileSync(path.join(out, image), cut(png, box)); made = true; }
    } catch (e) { said.push(`[peers] no close view: ${e.message}`); }
    if (!made) fs.copyFileSync(path.join(out, full), path.join(out, image));
    const b = fs.readFileSync(path.join(out, image));
    entries.push({ name, features: ['messages'], expect, unchanged: null, image, full, previous, width: b.readUInt32BE(16), height: b.readUInt32BE(20),
      log: [...said, ...newLogLines()] });
    previous = full;
    fs.writeFileSync(path.join(out, 'look.json'), JSON.stringify(entries, null, 2));
  };

  /* ── cells ── */
  const only = CELLS ? new RegExp(CELLS) : null;
  const cell = (name, title, from, to) => {
    const c = { name, title, from: from && from.title, to: to && to.title, fromAgent: from && from.agent.id, toAgent: to && to.agent.id, result: 'not run',
      via: '', note: '', failures: [] };
    results.push(c);
    return c;
  };
  const ok = (c, cond, what, detail) => {
    const good = check(cond, `${c.name}: ${what}`, detail);
    if (!good) c.failures.push(what);
    return good;
  };
  const run = async (c, fn, after) => {
    if (only && !only.test(c.name)) return;
    console.log(`\n── ${c.name}`);
    try { await fn(); } catch (e) { ok(c, false, 'ran to its end', String((e && e.stack) || e).split('\n').slice(0, 4).join(' | ')); }
    if (after) { try { await after(); } catch (e) { c.note = [c.note, `tidying up after it failed: ${(e && e.message) || e}`].filter(Boolean).join('; '); } }
    if (c.result === 'not run') c.result = c.failures.length ? 'fail' : 'pass';
  };
  const send = (from, to, text) => within(() => from.agent.m.send(page, from.agent.handle, from.key, to.key, text), 120000, `${from.agent.label}: send()`);
  const lastReceived = (conv) => within(() => conv.agent.m.lastReceived(page, conv.agent.handle, conv.key), 40000, `${conv.agent.label}: lastReceived()`);
  /* The conversations that have shown a message from another conversation in this run, for what a picture expects
     above the newest one. */
  const delivered = new Set();
  /* Waits for `to` to show `text` as its newest message from another conversation, and checks how it is drawn. */
  const received = async (c, from, to, text, kind) => {
    let last = null, error = '';
    const got = await until(async () => {
      try { last = await lastReceived(to); error = ''; } catch (e) { error = e.message; return null; }
      return last && last.text === text ? last : null;
    }, 40000, 700);
    if (!ok(c, !!got, `${to.title} shows the message`, error || last)) return null;
    delivered.add(to.key);
    ok(c, got.kind === kind, kind === 'supervisor' ? 'as one from its supervisor' : 'as one from another conversation', got.kind);
    ok(c, typeof got.label === 'string' && got.label.includes(from.title), `labelled with the sender's title, ${from.title}`, got.label);
    const bar = kind === 'supervisor' ? await supervisorBar() : await barOf(from.colour);
    ok(c, got.barColor === bar, `with a bar in ${kind === 'supervisor' ? 'the supervisor\'s purple' : colourWords(from.colour)}`, { got: got.barColor, want: bar });
    return got;
  };
  /* The turn the message started, in Agent Plus's attention file. */
  const turned = async (c, to, before, t0) => {
    /* A source may leave lastTurnByUser out once the reply has been seen: Agent Plus announces only unseen replies, so
       the field matters only while the reply is unseen (docs/protocol.md, Notifications). */
    const it = await until(() => { const x = attentionOf(to.key); return x && x.lastActiveAt >= t0 && (x.lastTurnByUser === false || !x.unseen) ? x : null; }, 30000, 500);
    ok(c, !!it, 'Agent Plus\'s attention file reports the turn it started with lastTurnByUser false, or its reply already seen', attentionOf(to.key));
    if (it && it.lastTurnByUser !== false) c.note = [c.note, `${to.title} left lastTurnByUser out, its reply already seen`].filter(Boolean).join('; ');
    const now = it || attentionOf(to.key);
    ok(c, !!now && now.lastUserAt < t0 && (!before || now.lastUserAt <= before.lastUserAt), 'and a lastUserAt the message did not move', { before, now, sentAt: t0 });
  };
  const conv = (agent, which) => agent.convs[which];

  /* On a first install Agent Plus asks once which token mode to use (src/token-choice.js), whatever the setting says; the
     notice would cover the pictures, so it is waited for and closed. */
  const asked = await until(async () => (await toasts()).some((t) => t.includes(ASK_TOKEN)), 30000, 300);
  if (asked) await clearToasts();
  else console.log('  note  Agent Plus did not ask for a token mode in 30 s');

  for (const a of agents) {
    if (typeof a.m.ready === 'function') await within(() => a.m.ready(page, a.handle), 60000, `${a.label}: ready()`);
  }

  console.log('\n── conversations');
  for (const a of agents) {
    for (const which of ['A', 'B']) {
      const title = `${a.label} ${which}`;
      const key = await within(() => a.m.open(page, a.handle, title), 150000, `${a.label}: open()`);
      if (typeof key !== 'string' || !key.startsWith(`${a.id}:`) || key.length <= a.id.length + 1) throw new Error(`${a.label}: open() gave ${JSON.stringify(key)}, not ${a.id}:<session id>`);
      a.convs[which] = { key, title, agent: a, sessionId: key.slice(a.id.length + 1), colour: COLOURS[`${a.id} ${which}`] || '' };
      console.log(`  ${title}: ${key}`);
    }
  }
  /* Title colours as a session list gives them, in its record in the shared folder. */
  const store = require('../../src/session-store');
  const record = store.createStore({ dir: path.join(p.shared, store.STORE_DIR), key: store.projectOf([p.folder]).key, label: path.basename(p.folder) });
  for (const a of agents) for (const x of Object.values(a.convs)) if (x.colour) record.color([[a.id, x.sessionId]], x.colour);
  record.flush();
  record.dispose();
  const everyone = agents.flatMap((a) => Object.values(a.convs));
  await call(`${CORE} if (!globalThis.agentPlusPeerTest) globalThis.agentPlusPeerTest = core.onDidChangeAllConversations(() => {}); return true;`);
  let listed = [];
  const known = await until(async () => {
    listed = await call(`${CORE} return core.allConversations().map((c) => [c.sourceId + ':' + c.sessionId, c.color || '']);`);
    const m = new Map(listed);
    return everyone.every((x) => m.has(x.key) && m.get(x.key) === x.colour);
  }, 60000, 500);
  check(known, 'Agent Plus lists the six conversations, each with the title colour its session list record gives it', listed);
  await look('peers-window', `The whole window once the six conversations are open: ${everyone.map((x) => `"${x.title}"`).join(', ')}, each in a tab of the editor or in its agent's own panel (tabs may be scrolled out of the strip). The conversation in front shows its page. No error notification.`, null);

  /* The nine pairs of agents: the first conversation of each sends to the second of each. */
  for (const tx of agents) {
    for (const rx of agents) {
      const from = conv(tx, 'A'), to = conv(rx, 'B');
      const c = cell(`${tx.id}-to-${rx.id}`, `${tx.label} to ${rx.label}`, from, to);
      await run(c, async () => {
        const text = `Hello from ${from.title} to ${to.title}.`;
        const want = tx.id === 'claude-code' && rx.id === 'claude-code' ? NATIVE : 'generic';
        const before = attentionOf(to.key);
        const t0 = Date.now();
        const r = await send(from, to, text);
        c.via = (r && r.via) || '';
        ok(c, !!r && r.via === want, want === NATIVE ? `it goes on the native channel ${NATIVE}` : 'it goes on Agent Plus\'s channel', r);
        if (r && r.outcome === 'native') {
          if (ok(c, tx.standIn, 'only a stand-in stops at the sentence on how to send on a native channel', r)) {
            ok(c, typeof r.instruction === 'string' && r.instruction.includes(to.title), `the list gives the sentence on how to send there, with the address of ${to.title}`, r.instruction);
            c.note = 'the sentence on how to send only (stand-in)';
          }
          await show(from);
          await look(c.name, `The editor shows the ${tx.label} conversation "${from.title}" in front. Its newest line says that to reach "${to.title}" the list says to send the message with SendMessage to "${to.title}", and that it waits for approval when one of the two conversations bypasses permission prompts and the other does not. A line above it says it listed the conversations it can reach. The page draws no message from another conversation for this cell.`);
          return;
        }
        ok(c, !!r && r.outcome === 'submitted', `${to.title} takes it as input`, r);
        await received(c, from, to, text, 'peer');
        await turned(c, to, before, t0);
        await show(to);
        await look(c.name, `The editor shows the ${rx.label} conversation "${to.title}" in front. Its newest message from another conversation is "${text}", from the ${tx.label} conversation "${from.title}": drawn apart from the user's own lines and the agent's replies, on a shaded background with a bar down its left side in ${colourWords(from.colour)}, and labelled with the sender's title. Nothing in the page is cut off, and there is no error text.`);
      });
    }
  }

  const [cc, cx, oc] = agents;
  {
    const from = conv(oc, 'A'), to = conv(cx, 'A');
    const c = cell('limit', 'The second message in a row, with the limit at 1', from, to);
    await run(c, async () => {
      const first = `First in a row: from ${from.title} to ${to.title}.`, second = `Second in a row: from ${from.title} to ${to.title}.`;
      await setting('agentPlus.messages.maxInARow', 1);
      try {
        ok(c, !!await until(() => pairsMax() === 1, 10000, 200), 'with agentPlus.messages.maxInARow at 1 the window writes 1 as the limit', pairsMax());
        const r1 = await send(from, to, first);
        c.via = (r1 && r1.via) || '';
        ok(c, !!r1 && r1.via === 'generic' && r1.outcome === 'submitted', 'the first message goes on Agent Plus\'s channel and is taken as input', r1);
        await received(c, from, to, first, 'peer');
        const r2 = await send(from, to, second);
        ok(c, !!r2 && r2.outcome === 'refused' && (!r2.reason || /maxInARow/.test(r2.reason)), 'the second is refused, at the limit', r2);
        await sleep(3000);
        const now = await lastReceived(to);
        ok(c, !!now && now.text === first, `and ${to.title} still shows the first as its newest message from another conversation`, now);
        await show(to);
        await look(c.name, `The editor shows the ${cx.label} conversation "${to.title}" in front. Its newest message from another conversation is "${first}" from "${from.title}", with a bar in ${colourWords(from.colour)}. The second message, "${second}", appears nowhere in the page.`);
      } finally {
        await setting('agentPlus.messages.maxInARow', undefined);
        await until(() => pairsMax() === 5, 10000, 200);
      }
    });
  }

  {
    const keeper = agents.find((a) => typeof a.m.supervise === 'function');
    const sup = keeper ? conv(keeper, 'B') : null;
    /* Claude Code Plus manages Claude Code and OpenCode conversations; Codex conversations can be managed only once supervisors
       of any agent land, so an OpenCode conversation is the one supervised here. */
    const target = agents.find((a) => a !== keeper && a.id === 'opencode-plus') || agents.find((a) => a !== keeper && a.id !== 'claude-code') || agents.find((a) => a !== keeper);
    const to = target ? conv(target, 'A') : null;
    const c = cell('supervisor', 'A message from the receiver\'s supervisor', sup, to);
    if (!keeper) { c.note = 'no module gives supervise()'; console.log('\n── supervisor: not run, as no module gives supervise()'); }
    else {
      await run(c, async () => {
        const text = `From the supervisor: ${sup.title} to ${to.title}.`;
        await within(() => keeper.m.supervise(page, keeper.handle, sup.key, to.key), 30000, `${keeper.label}: supervise()`);
        let leads = [];
        const named = await until(async () => {
          leads = await call(`${CORE} return core.stewardsOf(arg[0], arg[1]);`, [to.agent.id, to.sessionId]);
          return (leads || []).some((s) => s.sourceId === sup.agent.id && s.sessionId === sup.sessionId);
        }, 15000, 300);
        ok(c, named, `Agent Plus names ${sup.title} among the supervisors of ${to.title}`, leads);
        const before = attentionOf(to.key);
        const earlier = delivered.has(to.key);
        const t0 = Date.now();
        const r = await send(sup, to, text);
        c.via = (r && r.via) || '';
        ok(c, !!r && r.via === 'generic' && r.outcome === 'submitted', 'it goes on Agent Plus\'s channel and is taken as input', r);
        await received(c, sup, to, text, 'supervisor');
        await turned(c, to, before, t0);
        await show(to);
        await look(c.name, `The editor shows the ${to.agent.label} conversation "${to.title}" in front. Its newest message from another conversation is "${text}", from "${sup.title}", drawn as one from its supervisor: its label names ${sup.title} as the supervisor and says the message did not come from the user, and its bar is the supervisor's purple, not the supervisor's title colour. ${earlier
          ? 'An earlier message from another conversation above it keeps its own label.'
          : `No earlier cell sent ${to.title} a message, so no other message from another conversation is drawn above it.`}`);
      });
    }
  }

  /* ── Supervisors of other agents ── */
  const coreOf = await call(`${CORE} return { version: core.version || '', features: Array.from(core.features || []) };`).catch(() => ({ version: '', features: [] }));
  const byId = Object.fromEntries(agents.map((a) => [a.id, a]));
  /* Each supervisor's agent opens one conversation for its cells, "<agent> supervisor"; the user's first message there
     is what lets it change its list (SAID_MS). */
  const supervisors = {};
  const supervisorOf = async (a) => {
    if (supervisors[a.id]) return supervisors[a.id];
    const title = `${a.label} supervisor`;
    const key = await within(() => a.m.open(page, a.handle, title), 150000, `${a.label}: open()`);
    if (typeof key !== 'string' || !key.startsWith(`${a.id}:`)) throw new Error(`${a.label}: open() gave ${JSON.stringify(key)}, not ${a.id}:<session id>`);
    console.log(`  ${title}: ${key}`);
    supervisors[a.id] = { key, title, agent: a, sessionId: key.slice(a.id.length + 1), colour: '' };
    return supervisors[a.id];
  };
  const stewardsNow = (x) => call(`${CORE} return core.stewardsOf(arg[0], arg[1]);`, [x.agent.id, x.sessionId]).catch(() => []);
  const isOn = (list, s) => (list || []).find((e) => e.sourceId === s.agent.id && e.sessionId === s.sessionId) || null;
  const tool = (s, name, fn, ms = 180000) => within(fn, ms, `${s.agent.label}: ${name}()`);
  /* The part of a supervise_peek answer after its "latest reply:" line (peeking.py). */
  const latestIn = (said) => { const lines = String(said || '').split('\n'); const i = lines.indexOf('latest reply:'); return i < 0 ? '' : lines.slice(i + 1).join('\n').trim(); };
  const noteOn = (c, what) => { c.note = [c.note, what].filter(Boolean).join('; '); };
  const writeAtomic = (file, text) => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); };
  /* The newest notice to `sup` that names `to`, has every string of `has` in it and is not `not`, or null after `ms`. */
  const noticeWith = async (sup, to, has, ms = 90000, not = null) => {
    let notice = null;
    const told = await until(async () => {
      notice = await tool(sup, 'lastNotice', () => sup.agent.m.lastNotice(page, sup.agent.handle, sup.key), 40000).catch(() => null);
      const t = typeof notice === 'string' ? notice.trim() : '';
      return t.startsWith(NOTICE) && t.includes(to.sessionId) && has.every((x) => t.includes(x)) && t !== String(not || '').trim() ? t : null;
    }, ms, 1500);
    return { told, notice };
  };
  /* What the supervisor's page shows of the newest notice, for the pictures. Codex Plus folds a notice to one dim line
     built from its text (its src/page/codex-extras-page.js), and Claude Code draws nothing for a message posted to a
     conversation's inbox, which is how Claude Code Plus sends its notices (its src/page/99-sweep.js). */
  const noticeShown = (sup, to, says) => (sup.agent.id === 'codex'
    ? `Its newest notice is folded to one dim line that begins "Supervisor notice from Claude Code Plus:" and names "${to.title}"; the line may be cut off at its end with "...".`
    : sup.agent.id === 'claude-code'
      ? 'Claude Code draws nothing for a notice that Claude Code Plus posts to the conversation, so the notice itself is not in the page; the newest turn, below the earlier ones, is the supervisor\'s reply to it.'
      : `Its newest notice begins "Supervisor notice from Claude Code Plus, not a message from the user", names "${to.title}" and ${says}.`);
  /* The rest of a notice picture. The page is scrolled to its newest turn, so the turn at the top edge of the view can be
     cut by it, and earlier turns can be above the view. */
  const restShown = (sup, calls = '') => `Above it are the supervisor's earlier turns${calls ? `; ${calls} came before it and can be above the view` : ''}. Nothing is cut off but ${sup.agent.id === 'codex' ? 'that line and ' : ''}the turn at the top edge of the view, and there is no error text.`;
  /* The state Agent Plus reports for `to`, as { state, activity }. */
  const stateOf = async (to) => {
    const all = await call(`${CORE} return core.allConversations().map((x) => ({ key: x.sourceId + ':' + x.sessionId, state: x.state, activity: x.activity || '' }));`).catch(() => []);
    return (all || []).find((x) => x.key === to.key) || null;
  };
  /* A row of `to`'s plan waits on the user with a question, written as the plan's row command writes one; the lead
     is told of the question. The plan is put back as it was afterwards. */
  const askedOnPlan = async (c, sup, to) => {
    const plan = await call(`${CORE} return typeof core.planPathOf === 'function' ? core.planPathOf(arg[0], arg[1]) : '';`, [to.agent.id, to.sessionId]).catch(() => '');
    if (!plan || !path.isAbsolute(plan)) { noteOn(c, `Agent Plus gives no plan path for ${to.title}, so no question was put on its plan`); return; }
    let before = null;
    try { before = fs.readFileSync(plan, 'utf8'); } catch (_) { before = null; }
    let doc = null;
    try { doc = before ? JSON.parse(before) : null; } catch (_) { doc = null; }
    if (!doc || !Array.isArray(doc.nodes)) doc = { format: 1, nodes: [] };
    const question = `Should ${to.title} run the slow test again before it reports to ${sup.title}?`;
    const at = new Date().toISOString();
    doc.nodes.push({ title: 'Report the checks', state: 'waiting', waitingOn: 'user', question, opened: at, since: at, asked: at });
    fs.mkdirSync(path.dirname(plan), { recursive: true });
    writeAtomic(plan, JSON.stringify(doc, null, 2));
    try {
      /* Claude Code Plus tells the lead of a question on a Claude Code conversation's plan when the conversation ends a
         turn or starts to wait for the user, not while it stays idle, so the supervisor passes a message on and the turn
         it starts ends with the question on the plan. A message passed on is not one the user typed there, so that
         turn brings no second notice. */
      if (to.agent.id === 'claude-code') {
        const said = await tool(sup, 'relay', () => sup.agent.m.relay(page, sup.agent.handle, sup.key, to.key, `${sup.title.split(' ')[0]} asks for you: report the checks once the user answers.`));
        ok(c, typeof said === 'string' && /^Sent: /.test(said), `supervise_relay sends ${to.title} a message, so that a turn of it ends with the question on its plan`, said);
      }
      const { told, notice } = await noticeWith(sup, to, [question]);
      ok(c, !!told, `${sup.title} gets a notice that names ${to.title} and quotes the question a row of its plan puts to the user`, notice);
      await show(sup);
      await look(`${c.name}-asked`, `The editor shows the ${sup.agent.label} conversation "${sup.title}" in front. ${noticeShown(sup, to, `quotes "${question}" as a question for the user`)} ${restShown(sup)}`);
    } finally {
      if (before === null) fs.rmSync(plan, { force: true }); else writeAtomic(plan, before);
    }
  };
  /* `to` waits on a permission prompt: the lead is told that only the user can answer it in that window, and a message
     passed on meanwhile is not sent. The module denies the request afterwards. */
  const waitsOnPermission = async (c, sup, to, short) => {
    const T = to.agent;
    /* A question on the plan of another agent's conversation leaves it waiting for the user (docs/protocol.md,
       lastUserAt), and Claude Code Plus tells the lead when a wait starts, so a prompt that came while the conversation
       still waited on that question would bring no notice of its own. The prompt comes once Agent Plus reports the
       conversation as not waiting and Claude Code Plus has looked at it since. */
    if (T.id !== 'claude-code') {
      let now = null;
      const calm = await until(async () => { now = await stateOf(to); return now && now.activity !== 'waiting' && now.state !== 'prompt' ? now : null; }, 30000, 500);
      if (!calm) noteOn(c, `Agent Plus still reported ${to.title} as ${JSON.stringify(now)} 30 s after its plan was put back`);
      await sleep(LOOK_MS);
    }
    const prior = await tool(sup, 'lastNotice', () => sup.agent.m.lastNotice(page, sup.agent.handle, sup.key), 40000).catch(() => null);
    await tool(to, 'waitOnPermission', () => T.m.waitOnPermission(page, T.handle, to.key), 150000);
    try {
      const words = T.id === 'claude-code' ? CLAUDE_PROMPT : ONLY_USER;
      const { told, notice } = await noticeWith(sup, to, [words], PROMPT_NOTICE_MS, prior);
      ok(c, !!told, `${sup.title} gets a new notice that ${to.title} waits on the user's answer to a permission prompt`, { prior, newest: notice });
      await show(sup);
      await look(`${c.name}-prompt`, `The editor shows the ${sup.agent.label} conversation "${sup.title}" in front. ${noticeShown(sup, to, T.id === 'claude-code' ? 'says that it waits on the user\'s answer to a permission prompt' : 'says that it waits for the user in its window and that only the user can answer it there')} ${restShown(sup)}`);
      const text = `${short} asks for you: carry on once the command is approved.`;
      const said = await tool(sup, 'relay', () => sup.agent.m.relay(page, sup.agent.handle, sup.key, to.key, text));
      ok(c, typeof said === 'string' && !/^(Sent|Queued)/.test(said), 'while the prompt is open, supervise_relay does not send the message or queue it', said);
    } finally {
      try { await tool(to, 'endPermission', () => T.m.endPermission(page, T.handle, to.key), 120000); } catch (e) { noteOn(c, `endPermission failed: ${(e && e.message) || e}`); }
    }
  };
  for (const [sid, tid] of SUPERVISES) {
    const S = byId[sid], T = byId[tid];
    const to = conv(T, LOOKED_AFTER[tid]);
    const c = cell(`${sid}-supervises-${tid}`, `${S.label} supervisor of a ${T.label} conversation`, null, to);
    Object.assign(c, { from: `${S.label} supervisor`, fromAgent: sid, supervises: true });
    if (only && !only.test(c.name)) continue;
    const missing = [];
    const lacking = SUPERVISOR_MEMBERS.filter((m) => typeof S.m[m] !== 'function');
    if (lacking.length) missing.push(`the ${S.label} module gives no ${lacking.join(', ')}`);
    if (typeof T.m.say !== 'function') missing.push(`the ${T.label} module gives no say`);
    if (typeof cc.m.supervise !== 'function') missing.push('the Claude Code module gives no supervise');
    else if (cc.m.supervisesAnyAgent !== true) missing.push('the Claude Code module does not set supervisesAnyAgent, so its supervise may not take another agent\'s supervisor');
    const features = SUPERVISOR_FEATURES.filter((f) => !coreOf.features.includes(f));
    if (features.length) missing.push(`Agent Plus ${coreOf.version} lists no ${features.join(' or ')} feature`);
    if (missing.length) {
      c.note = missing.join('; ');
      console.log(`\n── ${c.name}: not run, as ${c.note}`);
      continue;
    }
    let tidy = false, supNow = null;
    await run(c, async () => {
      const sup = await supervisorOf(S);
      supNow = sup;
      const short = sup.title.split(' ')[0];

      /* The user ticks the conversation for the supervisor, which leads it. */
      const earlier = cc.standIn ? null : await tool(sup, 'lastNotice', () => S.m.lastNotice(page, S.handle, sup.key), 40000).catch(() => null);
      await within(() => cc.m.supervise(page, cc.handle, sup.key, to.key), 30000, `${cc.label}: supervise()`);
      let leads = [];
      const led = await until(async () => { leads = await stewardsNow(to); const e = isOn(leads, sup); return e && e.lead === true ? e : null; }, 15000, 300);
      ok(c, !!led, `Agent Plus names ${sup.title} the lead supervisor of ${to.title}`, leads);
      let everyone = [];
      const flagged = await until(async () => {
        everyone = await call(`${CORE} return core.allConversations().map((x) => ({ key: x.sourceId + ':' + x.sessionId, supervises: x.supervises }));`);
        const e = everyone.find((x) => x.key === sup.key);
        return e && e.supervises === true ? e : null;
      }, 15000, 300);
      ok(c, !!flagged, `allConversations() marks ${sup.title} with supervises: true`, everyone.find((x) => x.key === sup.key) || everyone);
      /* Claude Code Plus tells a lead of a turn the user typed in a conversation only when an open row of the lead's own
         plan names it, so the supervisor's plan gets one, where Agent Plus's planPathOf() says it is. */
      const plan = await call(`${CORE} return typeof core.planPathOf === 'function' ? core.planPathOf(arg[0], arg[1]) : '';`, [S.id, sup.sessionId]).catch(() => '');
      if (plan && path.isAbsolute(plan)) {
        fs.mkdirSync(path.dirname(plan), { recursive: true });
        fs.writeFileSync(plan, JSON.stringify({ format: 1, nodes: [{ title: `Look after "${to.title}" (${to.key}) until its checks pass`, state: 'doing' }] }, null, 2));
      } else {
        c.note = [c.note, `Agent Plus gives no plan path for ${sup.title}, so its plan names no conversation`].filter(Boolean).join('; ');
      }
      /* With the tick and that row, Claude Code Plus tells the lead, at its next look at the conversations, of a turn
         the user typed in the conversation in the last 30 minutes, such as one an earlier cell started. The notice
         starts a turn of the supervisor's, and a request made while it comes in can be taken as part of that turn, so
         nothing is asked of the supervisor until such a notice has come or there has been time for one. */
      if (!cc.standIn) {
        await until(async () => {
          const n = await tool(sup, 'lastNotice', () => S.m.lastNotice(page, S.handle, sup.key), 40000).catch(() => null);
          const t = typeof n === 'string' ? n.trim() : '';
          return t && t !== (earlier || '').trim() && t.startsWith(NOTICE) && t.includes(to.sessionId) ? t : null;
        }, SETTLE_MS, 1500);
      }

      /* A message passed on for the user is the user's (docs/protocol.md, Conversations, lastTurnByUser; Messages in a
         row, User message time): the turn it starts moves lastUserAt and is not reported as lastTurnByUser false. */
      const text = `${short} asks for you: please run the checks on ${to.title} again.`;
      const t0 = Date.now();
      const said = await tool(sup, 'relay', () => S.m.relay(page, S.handle, sup.key, to.key, text));
      ok(c, typeof said === 'string' && /^Sent: /.test(said), 'supervise_relay answers that the message was sent', said);
      await received(c, sup, to, text, 'supervisor');
      const it = await until(() => { const x = attentionOf(to.key); return x && x.lastActiveAt >= t0 && x.lastUserAt >= t0 ? x : null; }, 30000, 500);
      ok(c, !!it, 'Agent Plus\'s attention file reports the turn it started with a lastUserAt the message moved, as a message sent for the user counts as the user\'s', attentionOf(to.key));
      ok(c, !!it && it.lastTurnByUser === true, 'and does not report lastTurnByUser false for that turn', it);
      await show(to);
      await look(`${c.name}-passed-on`, `The editor shows the ${T.label} conversation "${to.title}" in front. Its newest message from another conversation is "${text}", which the ${S.label} conversation "${sup.title}" passed on for the user: it is drawn as a supervisor's message, with the supervisor's fixed purple bar down its left side and a label or badge that names "${sup.title}". A reply from ${T.label} follows it. Earlier messages from other conversations may be above it, each with its own label. Nothing in the page is cut off, and there is no error text.`);

      /* What the supervisor reads of the conversation: its title, and the reply it wrote after the user's last message,
         which is now the message passed on. */
      const seen = await tool(sup, 'peek', () => S.m.peek(page, S.handle, sup.key, to.key));
      ok(c, typeof seen === 'string' && !/^Not done/.test(seen) && seen.includes(`"${to.title}"`), `supervise_peek reads ${to.title}, naming it by its title`, seen);
      const latest = latestIn(seen);
      ok(c, !!latest && latest !== '(none found)', 'and gives the reply to the message passed on as its latest reply', seen);

      /* A Claude Code conversation has no inbox on Windows, so a Claude Code supervisor gets no notices there. */
      const noInbox = S.id === 'claude-code' && process.platform === 'win32';
      if (noInbox) noteOn(c, 'on Windows a Claude Code conversation has no inbox, so the notice steps were not run');
      /* The user types in the conversation directly; Claude Code Plus tells the lead, quoting the line typed. */
      if (!noInbox) {
        const prior = await tool(sup, 'lastNotice', () => S.m.lastNotice(page, S.handle, sup.key), 40000);
        const typed = `Typed in ${to.title} directly: look at the slow test as well.`;
        const t1 = Date.now();
        await tool(to, 'say', () => T.m.say(page, T.handle, to.key, typed), 150000);
        const own = await until(() => { const x = attentionOf(to.key); return x && x.lastUserAt >= t1 ? x : null; }, 30000, 500);
        ok(c, !!own && own.lastTurnByUser === true, `what say() typed starts a turn of the user's in ${to.title}`, attentionOf(to.key));
        let notice = null;
        const told = await until(async () => {
          notice = await tool(sup, 'lastNotice', () => S.m.lastNotice(page, S.handle, sup.key), 40000).catch(() => null);
          const t = typeof notice === 'string' ? notice.trim() : '';
          return t && t !== (prior || '').trim() && t.startsWith(NOTICE) && t.includes(to.sessionId) && t.includes(typed) ? t : null;
        }, 90000, 1500);
        ok(c, !!told, `${sup.title} gets a notice from Claude Code Plus that names ${to.title} and quotes what the user typed there`, { prior, newest: notice });
        await show(sup);
        await look(`${c.name}-told`, `The editor shows the ${S.label} conversation "${sup.title}" in front. ${noticeShown(sup, to, `says that it finished a turn the user started by typing in it directly, not through the supervisor, quoting "${typed}"`)} ${restShown(sup, `the calls that passed a message on to "${to.title}" and read it`)}`);
      }

      /* A question for the user on the conversation's plan, and a permission prompt it waits on. The stand-in for Claude
         Code does not play Claude Code Plus's notices of either. */
      if (cc.standIn) noteOn(c, 'the Claude Code module is the stand-in, which sends no notice of a plan question or a permission prompt');
      else if (!noInbox) {
        await exec(SUPERVISOR_VIEW).catch((e) => noteOn(c, `opening the Supervisor panel failed: ${(e && e.message) || e}`));
        await sleep(1000);
        await askedOnPlan(c, sup, to);
        const lacks = WAIT_MEMBERS.filter((m) => typeof T.m[m] !== 'function');
        if (lacks.length) noteOn(c, `the ${T.label} module gives no ${lacks.join(' or ')}, so the permission prompt part was not run`);
        else await waitsOnPermission(c, sup, to, short);
      }

      /* A bare session id of another agent's conversation is not taken as a Claude Code conversation: Claude Code Plus
         refuses it and names the key to give. Run when the Claude Code module says its extension does so. */
      if (T.id !== 'claude-code' && cc.m.refusesBareIds === true) {
        const bare = await tool(sup, 'manage', () => S.m.manage(page, S.handle, sup.key, to.sessionId, 'take'));
        ok(c, typeof bare === 'string' && !/^Done: /.test(bare) && bare.includes(to.key), `supervise_manage take with the bare session id of ${to.title} is refused, naming ${to.key}`, bare);
      }

      /* The supervisor changes its own list, which needs the user's message in the supervisor conversation to be under
         30 minutes old; the first message, typed when it was opened, is one. A supervisor left with no conversation is
         one no more, and Claude Code Plus refuses its requests, so it ticks one more conversation and unticks it while
         it still has the first, then unticks the first. */
      const userAt = (attentionOf(sup.key) || {}).lastUserAt || 0;
      if (Date.now() - userAt >= SAID_MS) c.note = [c.note, `the user's last message in ${sup.title} is more than 30 minutes old, so Claude Code Plus refuses a change of its list`].filter(Boolean).join('; ');
      const extra = conv(S, 'A');
      const back = await tool(sup, 'manage', () => S.m.manage(page, S.handle, sup.key, extra.key, 'take'));
      ok(c, typeof back === 'string' && /^Done: /.test(back), 'supervise_manage take answers done', back);
      let now = [];
      const again = await until(async () => { now = await stewardsNow(extra); return isOn(now, sup); }, 15000, 300);
      ok(c, !!again, `and Agent Plus names ${sup.title} among the supervisors of ${extra.title}`, now);
      const off = async (x, what) => {
        const r = await tool(sup, 'manage', () => S.m.manage(page, S.handle, sup.key, x.key, 'drop'));
        ok(c, typeof r === 'string' && /^Done: /.test(r), `supervise_manage drop answers done${what}`, r);
        let left = [];
        const gone = await until(async () => { left = await stewardsNow(x); return isOn(left, sup) ? null : true; }, 15000, 300);
        ok(c, !!gone, `and Agent Plus names ${sup.title} no more among the supervisors of ${x.title}`, left);
      };
      await off(extra, ` for ${extra.title}`);
      await off(to, ` for ${to.title}, leaving it as the cell found it`);
      tidy = true;
    }, async () => {
      /* A cell that stopped part way may have left its supervisor on the conversations, which would keep the next cell's
         supervisor from leading them; it is taken off them here if it can be, and the cell says so if it cannot. */
      if (tidy || !supNow) return;
      for (const x of [to, conv(S, 'A')]) {
        try { await tool(supNow, 'manage', () => S.m.manage(page, S.handle, supNow.key, x.key, 'drop'), 60000); } catch (_) { /* said below */ }
        const left = await stewardsNow(x).catch(() => []);
        if (isOn(left, supNow)) c.note = [c.note, `${supNow.title} is still among the supervisors of ${x.title}, which the next cells may run into`].filter(Boolean).join('; ');
      }
    });
  }

  /* Last, as it leaves the message in the input box of the Claude Code conversation, where what say() types in the
     cells above would otherwise be sent with it, and the turn would not be the user's. */
  {
    const from = conv(oc, 'B'), to = conv(cc, 'A');
    const c = cell('bypass', 'A receiver that bypasses permission prompts', from, to);
    await run(c, async () => {
      const text = `For the input box: from ${from.title} to ${to.title}.`;
      await within(() => cc.m.setInbound(cc.handle, to.key, { mode: 'bypass' }), 30000, `${cc.label}: setInbound()`);
      try {
        const before = await lastReceived(to);
        const t0 = Date.now();
        const r = await send(from, to, text);
        c.via = (r && r.via) || '';
        ok(c, !!r && r.via === 'generic', 'it goes on Agent Plus\'s channel', r);
        ok(c, !!r && r.outcome === 'drafted', `${to.title}, which bypasses permission prompts, puts it in its input box only`, r);
        let box = '';
        const filled = await until(async () => { box = await within(() => cc.m.draft(page, cc.handle, to.key), 40000, `${cc.label}: draft()`); return typeof box === 'string' && box.includes(text); }, 30000, 700);
        ok(c, filled, 'its input box holds the message', box);
        const head = `Message from "${from.title}" (${from.key}), not from the user:`;
        ok(c, typeof box === 'string' && box.startsWith(`${head}\n`), 'with the first line naming the sender above it', box);
        const after = await lastReceived(to);
        ok(c, JSON.stringify(after) === JSON.stringify(before), 'and nothing more is shown as received', { before, after });
        const it = attentionOf(to.key);
        ok(c, !it || it.lastUserAt < t0, 'and its lastUserAt is not moved', it);
        await show(to);
        await look(c.name, `The editor shows the ${cc.label} conversation "${to.title}" in front, which bypasses permission prompts${cc.standIn ? ' (the line above its input box says so)' : ''}. Its input box holds a message: the line ${head}, then "${text}". The page shows that message nowhere above the box: it was not sent into the conversation.`);
      } finally {
        await within(() => cc.m.setInbound(cc.handle, to.key, { mode: 'default' }), 30000, `${cc.label}: setInbound()`).catch((e) => console.log(`  note  ${e.message}`));
      }
    });
  }
}

/* The table of the nine pairs, the three other cells, and what failed, in peers.md and peers.json. */
function writeResults(agents, results, out) {
  const say = (c) => {
    if (!c) return 'not run';
    if (c.result === 'fail') return `FAIL: ${c.failures[0]}${c.failures.length > 1 ? ` (and ${c.failures.length - 1} more)` : ''}`;
    if (c.result === 'not run') return `not run${c.note ? `: ${c.note}` : ''}`;
    if (c.supervises) return `pass${c.note ? `, ${c.note}` : ''}`;
    return `pass, ${c.via === 'generic' ? 'Agent Plus\'s channel' : c.via}${c.note ? `, ${c.note}` : ''}`;
  };
  const find = (name) => results.find((c) => c.name === name);
  const lines = ['# Messages between conversations of three agents', '',
    `Agents: ${agents.map((a) => `${a.label} (${a.standIn ? 'stand-in' : `module ${a.file}`})`).join(', ')}.`, '',
    'Each row is the sender, each column the receiver.', '',
    `| from \\ to | ${agents.map((a) => a.label).join(' | ')} |`, `| --- |${agents.map(() => ' --- |').join('')}`];
  for (const tx of agents) lines.push(`| ${tx.label} | ${agents.map((rx) => say(find(`${tx.id}-to-${rx.id}`))).join(' | ')} |`);
  lines.push('', '| cell | from | to | result |', '| --- | --- | --- | --- |');
  for (const name of ['bypass', 'limit', 'supervisor']) {
    const c = find(name);
    lines.push(`| ${c ? c.title : name} | ${(c && c.from) || ''} | ${(c && c.to) || ''} | ${say(c)} |`);
  }
  const label = Object.fromEntries(agents.map((a) => [a.id, a.label]));
  lines.push('', 'Conversations supervising conversations of other agents:', '',
    '| cell | supervisor | looked after | result |', '| --- | --- | --- | --- |');
  for (const [sid, tid] of SUPERVISES) {
    const c = find(`${sid}-supervises-${tid}`);
    lines.push(`| \`${sid}-supervises-${tid}\` | ${(c && c.from) || `${label[sid]} supervisor`} | ${(c && c.to) || label[tid]} | ${say(c)} |`);
  }
  const failing = results.filter((c) => c.failures.length);
  lines.push('', `${passed} checks passed, ${failed} failed.`);
  if (failing.length) { lines.push('', '## What failed', ''); for (const c of failing) for (const f of c.failures) lines.push(`- ${c.name}: ${f}`); }
  fs.writeFileSync(path.join(out, 'peers.md'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'peers.json'), JSON.stringify({ agents: agents.map((a) => ({ id: a.id, standIn: a.standIn })), passed, failed, cells: results }, null, 2) + '\n');
  console.log('\n' + lines.join('\n'));
}

main().catch((e) => { console.error((e && e.stack) || e); process.exitCode = 1; });
