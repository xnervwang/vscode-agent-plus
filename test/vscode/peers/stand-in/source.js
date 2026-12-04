// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The stand-in extensions of test/vscode/peers.js, one per agent (the folders beside this file), each registering a
 * conversation source as that agent's extension does for messages between conversations (docs/protocol.md, "Messages
 * between conversations") and for supervisors of any agent ("Supervisors in any agent"):
 *
 *   claude-code     the shared command and the native channel claude-code-send-message, and the supervisors
 *                   (stewards, stewardList) that its module's supervise() sets, a supervisor of any agent among them;
 *                   it also plays the part of Claude Code Plus that takes supervisors' requests and sends them notices
 *                   (supervising.js claudeCodePlus)
 *   codex           the shared command as a tool, and the supervisor's tools (supervise)
 *   opencode-plus   the same as codex
 *
 * Each conversation is a webview tab of its own, drawn from what it holds: the user's and the agent's lines, each
 * message from another conversation in a grey box with a bar in the sender's title colour and a label naming the sender,
 * a message a supervisor passed on for the user in the same box with the supervisor's purple bar, each notice to a
 * supervisor in a dashed box, and an input box. Its module reads that page through Playwright.
 *
 * Its module drives it through the control folder its setting names (control.js): open a conversation, run the shared
 * command in one as its model would (a list or send request written to the messages folder as
 * shared/plugin/hooks/messaging.py writes it, its answer waited for as there), call a supervisor's tool (supervising.js
 * tools), type into one as its user would (say), and set how a conversation takes messages. madeRequest() confirms a
 * send only when that conversation ran the command with that text, and a supervisor's request only when it called that
 * tool with those parameters in the 5 minutes before it.
 *
 * A message from another conversation, known by its first line (src/message-line.js), starts a turn when the
 * conversation is idle, which reports lastTurnByUser false, and leaves lastUserAt alone; so does a notice. A message a
 * supervisor passed on for the user is the user's, and so is what say() types. One message from another conversation for
 * a conversation that bypasses permission prompts, or whose crossSessionInbound is hold, goes into its input box only;
 * refuse turns it down.
 *
 * At the end of each turn a Claude Code conversation has its transcript under ~/.claude/projects, and a Codex or
 * OpenCode one writes <session id>.reply.json beside the plan its planPath() names, which is where the supervisor's
 * peek and Claude Code Plus read what it last said and replied.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vscode = require('vscode');
const line = require('../../../../src/message-line');
const control = require('../control');
const { barCss, SUPERVISOR_BAR } = require('../colours');
const supervising = require('./supervising');
/* The supervisor's purple for the theme in front. */
const supervisorBar = () => { const k = vscode.window.activeColorTheme.kind; return k === 1 || k === 4 ? SUPERVISOR_BAR.light : SUPERVISOR_BAR.dark; };

const NATIVE = 'claude-code-send-message';
const LOGOS = path.join(__dirname, '..', '..', 'source');
const AGENTS = {
  'claude-code': { label: 'Claude Code', setting: 'claudeCode', logo: 'logo-claude.svg', via: 'command', native: true, stewards: true },
  codex: { label: 'Codex', setting: 'codex', logo: 'logo-codex.svg', via: 'tool', supervise: true },
  'opencode-plus': { label: 'OpenCode', setting: 'opencodePlus', logo: 'logo-opencode.svg', via: 'tool', supervise: true },
};
/* How long a request waits for a window to take it, and then for its answer: messaging.py's defaults. */
const UNTAKEN_MS = 15000, CLAIMED_MS = 50000;
const REPLY_MS = 1200;
/* The parameters of each supervisor's request kind besides its text, and the defaults of those a call may leave out
   (docs/protocol.md, "Supervisor request kinds"). */
const NAMES = { relay: ['to', 'action', 'asked'], manage: ['op', 'key', 'value'], 'take-lead': ['key', 'ask'], 'hand-over': ['key'] };
const DEFAULTS = { relay: { action: 'send', asked: false }, manage: { key: '', value: '' }, 'take-lead': { ask: false }, 'hand-over': {} };
const FIVE_MINUTES = 5 * 60000;
/* How many of the user's latest messages a reply file keeps (peeking.py MAX_SAID). */
const MAX_SAID = 5;

const esc = (s) => String(s).replace(/[<&>"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Writes a request to the messages folder and waits for its answer, as messaging.request_message() does. */
async function request(fields) {
  const dir = path.join(os.homedir(), '.agent-work-plan', 'messages');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = Date.now().toString(16) + crypto.randomBytes(6).toString('hex');
  const at = Date.now();
  const file = (ext) => path.join(dir, key + ext);
  fs.writeFileSync(file('.tmp'), JSON.stringify(Object.assign({ format: 1, key, at }, fields)), { mode: 0o600 });
  fs.renameSync(file('.tmp'), file('.json'));
  let claimedAt = 0;
  for (;;) {
    try {
      const r = JSON.parse(fs.readFileSync(file('.result.json'), 'utf8'));
      fs.unlinkSync(file('.result.json'));
      return r;
    } catch (_) { /* not yet */ }
    if (!claimedAt && !fs.existsSync(file('.json'))) claimedAt = Date.now();
    if (!claimedAt && Date.now() - at > UNTAKEN_MS) {
      try { fs.renameSync(file('.json'), file('.withdrawn')); fs.unlinkSync(file('.withdrawn')); return { outcome: 'untaken', reason: 'no window took the request' }; }
      catch (_) { claimedAt = Date.now(); }
    }
    if (claimedAt && Date.now() - claimedAt > CLAIMED_MS) return { outcome: 'unclear', reason: 'a window took the request and gave no answer' };
    await sleep(200);
  }
}

function activateAs(sourceId, context) {
  const agent = AGENTS[sourceId];
  const VIEW = `agentPlusPeerTest.${sourceId}`;
  const api = vscode.extensions.getExtension('xnervwang.agent-plus');
  const core = ((api && api.exports) || {}).agentPlus;
  /* The supervisor's first line as the Agent Plus in this window reads and writes it; none in a build older than
     supervisors of any agent. */
  let supLine = null;
  try { supLine = api ? require(path.join(api.extensionPath, 'src', 'supervisor-line.js')) : null; } catch (_) { supLine = null; }
  const changed = new vscode.EventEmitter(), focused = new vscode.EventEmitter(), stewardsChanged = new vscode.EventEmitter();
  context.subscriptions.push(changed, focused, stewardsChanged);
  const folder = () => ((vscode.workspace.workspaceFolders || [])[0] || { uri: { fsPath: '' } }).uri.fsPath;
  /* Where a Codex or OpenCode conversation's plan would be, beside which it writes its reply file. */
  const plans = path.join(os.homedir(), '.agent-plus-peer-test', sourceId, 'plans');

  /* sessionId -> conversation; sessionId -> its tab. */
  const list = new Map(), panels = new Map();
  /* The command runs each conversation made, which madeRequest() looks through, and its supervisor's tool calls. */
  const calls = [], toolCalls = [];
  /* The deliveries already answered, by their deliveryId, so one handed over twice gets the same outcome. */
  const delivered = new Map();
  let made = 0;

  /* Agent Plus keeps allConversations() current only while something listens. */
  if (core && typeof core.onDidChangeAllConversations === 'function') context.subscriptions.push(core.onDidChangeAllConversations(() => {}));
  const colourOf = (sid, id) => {
    const all = core && typeof core.allConversations === 'function' ? core.allConversations() : [];
    const c = (all || []).find((x) => x.sourceId === sid && x.sessionId === id);
    return c && c.color ? c.color : '';
  };
  const isSupervisor = (id, from) => {
    const of = core && typeof core.stewardsOf === 'function' ? core.stewardsOf(sourceId, id) : [];
    if ((of || []).some((s) => s.sourceId === from.sourceId && s.sessionId === from.sessionId)) return true;
    const lead = core && typeof core.stewardOf === 'function' ? core.stewardOf(sourceId, id) : null;
    return !!lead && lead.sourceId === from.sourceId && lead.sessionId === from.sessionId;
  };

  /* A Claude Code conversation's transcript, one line per message, as Claude Code keeps it. */
  const transcriptOf = (id) => path.join(os.homedir(), '.claude', 'projects', (folder() || 'folder').replace(/[^A-Za-z0-9]/g, '-'), `${id}.jsonl`);
  const transcribe = (c, role, text) => {
    if (sourceId !== 'claude-code') return;
    const row = { type: role, timestamp: new Date().toISOString(), sessionId: c.sessionId,
      message: role === 'user' ? { role, content: text } : { role, content: [{ type: 'text', text }] } };
    try { fs.mkdirSync(path.dirname(transcriptOf(c.sessionId)), { recursive: true }); fs.appendFileSync(transcriptOf(c.sessionId), `${JSON.stringify(row)}\n`); } catch (_) { /* best effort */ }
  };
  /* What the user said there, a supervisor's message for the user included, kept for the reply file. */
  const hear = (c, text) => { c.said.push({ text, at: Date.now() }); c.said = c.said.slice(-MAX_SAID); transcribe(c, 'user', text); };
  /* The file a Codex or OpenCode conversation writes at the end of each turn (peeking.py, reply file). */
  const replied = (c, reply) => {
    transcribe(c, 'assistant', reply);
    if (!agent.supervise) return;
    try {
      fs.mkdirSync(plans, { recursive: true });
      const file = path.join(plans, `${c.sessionId}.reply.json`);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ format: 1, at: Date.now(), lastUserAt: c.lastUserAt, said: c.said, reply }));
      fs.renameSync(`${file}.tmp`, file);
    } catch (_) { /* best effort */ }
  };

  const page = (c) => {
    const entries = c.entries.map((e) => {
      if (e.who === 'peer' || e.who === 'supervisor') {
        return `<div class="entry other" data-kind="${e.who}" data-from="${esc(e.from)}" style="border-left-color: ${e.bar}">`
          + `<div class="label">${esc(e.label)}</div><div class="text">${esc(e.text)}</div></div>`;
      }
      if (e.who === 'notice') return `<div class="entry notice"><div class="label">Notice to this supervisor</div><div class="text">${esc(e.text)}</div></div>`;
      return `<div class="entry ${e.who}"><span class="who">${e.who === 'user' ? 'You' : agent.label}</span><div class="text">${esc(e.text)}</div></div>`;
    }).join('');
    const mode = c.mode === 'bypass' ? 'bypasses permission prompts' : 'asks before risky tools';
    /* The entries scroll in a box whose content starts at its end (column-reverse), so the newest entry is in view without
       a script, as an agent's chat keeps it; the input box stays below them. A short list sits at the top of the box
       (the auto margin on its start side), and the box keeps room for its scroll bar so the input box lines up with it. */
    return `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';"><style>
      html, body { height: 100%; margin: 0; }
      body { box-sizing: border-box; display: flex; flex-direction: column; padding: 8px 20px 12px;
        font-family: var(--vscode-font-family); font-size: 13px; color: var(--vscode-foreground); }
      h2 { font-weight: 600; margin: 8px 0 2px; } .about { color: var(--vscode-descriptionForeground); margin: 0 0 8px; }
      #scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column-reverse; scrollbar-gutter: stable;
        border-top: 1px solid var(--vscode-panel-border); }
      #scroll::-webkit-scrollbar { width: 10px; } #scroll::-webkit-scrollbar-button { display: none; }
      #scroll::-webkit-scrollbar-thumb { background: var(--vscode-scrollbarSlider-background); }
      #entries { margin-bottom: auto; }
      .entry { max-width: 680px; margin: 10px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .who { display: block; font-weight: 600; margin-bottom: 2px; }
      .other { background: var(--vscode-textBlockQuote-background); border-left: 4px solid; padding: 6px 10px; }
      .other .label, .notice .label { color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
      .notice { border: 1px dashed var(--vscode-panel-border); padding: 6px 10px; }
      .box { flex: none; max-width: 680px; margin-right: 10px; padding-top: 8px; border-top: 1px solid var(--vscode-panel-border); }
      .mode { color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
      textarea { box-sizing: border-box; width: 100%; height: 72px; resize: none; font: inherit; color: var(--vscode-input-foreground);
        background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); padding: 6px; }
    </style></head><body data-conversation="${esc(`${sourceId}:${c.sessionId}`)}">
      <h2>${esc(c.title)}</h2><p class="about">A stand-in ${esc(agent.label)} conversation of the Agent Plus peer test.</p>
      <div id="scroll"><div id="entries">${entries}</div></div>
      <div class="box"><div class="mode">This conversation ${mode}.</div><textarea id="draft" readonly placeholder="Ask ${esc(agent.label)}">${esc(c.draft)}</textarea></div>
    </body></html>`;
  };
  const draw = (c) => { const p = panels.get(c.sessionId); if (p) p.webview.html = page(c); };
  const fire = (c) => { if (c) draw(c); changed.fire(); };

  const tabSession = (tab) => {
    if (!tab || !(tab.input instanceof vscode.TabInputWebview) || !String(tab.input.viewType).endsWith(VIEW)) return undefined;
    for (const [id, c] of list) if (c.title === tab.label && panels.has(id)) return id;
    return undefined;
  };
  const frontTab = () => { const g = vscode.window.tabGroups.activeTabGroup; return g && g.activeTab; };
  const inFront = (id) => tabSession(frontTab()) === id;
  const markSeen = (id) => {
    const c = list.get(id);
    if (!c || !c.unseen) return;
    c.unseen = false;
    if (c.state === 'unread') c.state = 'idle';
    fire(c);
  };
  const openTab = (id) => {
    const c = list.get(id);
    if (!c) return false;
    const had = panels.get(id);
    if (had) { had.reveal(had.viewColumn, false); markSeen(id); return true; }
    const panel = vscode.window.createWebviewPanel(VIEW, c.title, { viewColumn: vscode.ViewColumn.Active, preserveFocus: false }, {});
    panels.set(id, panel);
    panel.webview.html = page(c);
    panel.onDidChangeViewState((e) => { if (e.webviewPanel.active) { markSeen(id); focused.fire({ sessionId: id }); } });
    panel.onDidDispose(() => { if (panels.get(id) === panel) panels.delete(id); changed.fire(); });
    markSeen(id);
    return true;
  };

  /* A turn the conversation runs: working for a moment, then stopped with a reply, unread unless it is in front. */
  const turn = (c, byUser, reply) => {
    Object.assign(c, { state: 'working', activity: 'working', lastActiveAt: Date.now(), lastTurnByUser: byUser });
    fire(c);
    setTimeout(() => {
      c.entries.push({ who: 'agent', text: reply });
      const front = inFront(c.sessionId);
      Object.assign(c, { state: front ? 'idle' : 'unread', activity: 'stopped', unseen: !front, lastActiveAt: Date.now(), lastReplyAt: Date.now() });
      replied(c, reply);
      fire(c);
    }, REPLY_MS);
  };

  const take = (id, text) => {
    const c = list.get(id);
    if (!c) return { outcome: 'notReceived', reason: 'no such conversation' };
    /* A notice or a hand-off to a supervisor: not the user's words, and it starts a turn of its own. */
    if (supervising.isNotice(text)) {
      c.entries.push({ who: 'notice', text });
      if (c.activity === 'working') fire(c);
      else turn(c, false, 'Noted.');
      return { outcome: 'submitted' };
    }
    /* A message a supervisor passed on for the user: the user's, drawn under the supervisor's name. */
    const sup = supLine ? supLine.senderOf(text) : null;
    if (sup) {
      if (c.mode === 'bypass' || c.inbound === 'hold') { c.draft = text; fire(c); return { outcome: 'drafted' }; }
      const name = sup.title || sup.key;
      c.entries.push({ who: 'supervisor', from: sup.key, text: supLine.bodyOf(text), bar: supervisorBar(), label: `Sent for you by supervisor ${name}` });
      c.lastUserAt = Date.now();
      hear(c, text);
      if (c.activity === 'working') fire(c);
      else turn(c, true, `Did what the supervisor ${name} passed on.`);
      return { outcome: 'submitted' };
    }
    const m = line.messageFrom(text);
    if (!m) {
      c.entries.push({ who: 'user', text });
      c.lastUserAt = Date.now();
      hear(c, text);
      turn(c, true, 'Done.');
      return { outcome: 'submitted' };
    }
    if (c.inbound === 'refuse') return { outcome: 'notReceived', reason: 'this conversation takes no messages from other conversations (crossSessionInbound is refuse)' };
    if (c.mode === 'bypass' || c.inbound === 'hold') {
      c.draft = text;
      fire(c);
      return { outcome: 'drafted' };
    }
    const kind = isSupervisor(id, m) ? 'supervisor' : 'peer';
    c.entries.push({ who: kind, from: m.key, text: m.body, bar: kind === 'supervisor' ? supervisorBar() : barCss(colourOf(m.sourceId, m.sessionId)),
      label: kind === 'supervisor' ? `From supervisor ${m.title}, not from you` : `Message from ${m.title}` });
    transcribe(c, 'user', text);
    if (c.activity === 'working') fire(c);
    else turn(c, false, `Read the message from ${m.title}.`);
    return { outcome: 'submitted' };
  };

  /* Whether conversation `id` called the tool of supervisor's request `kind` with these parameters, by the same means,
     before the request and no earlier than 5 minutes before it. */
  const calledTool = (id, kind, text, d) => {
    if (!NAMES[kind] || !d || typeof d.at !== 'number' || d.via !== 'tool') return false;
    if (Object.keys(d).filter((k) => k !== 'at' && k !== 'via').sort().join() !== NAMES[kind].slice().sort().join()) return false;
    return toolCalls.some((x) => x.sessionId === id && x.tool === supervising.TOOLS[kind] && x.at <= d.at && x.at >= d.at - FIVE_MINUTES
      && (kind === 'manage' || kind === 'take-lead' ? '' : x.params.text) === text
      && NAMES[kind].every((n) => (n in x.params ? x.params[n] : DEFAULTS[kind][n]) === d[n]));
  };
  /* The supervisors' table and requests, as Claude Code Plus keeps and takes them (Claude Code only). */
  const ccPlus = agent.stewards ? supervising.claudeCodePlus({ core, supLine, own: { list, take }, changed: () => stewardsChanged.fire() }) : null;
  if (ccPlus) context.subscriptions.push({ dispose: ccPlus.dispose });
  const tools = agent.supervise ? supervising.tools() : null;

  const source = {
    protocol: 1,
    id: sourceId,
    label: agent.label,
    extensionId: `agent-plus-test.peer-${sourceId}`,
    features: ['messages', ...(agent.stewards ? ['stewards', 'stewardList'] : []), ...(agent.supervise ? ['supervise'] : [])],
    logo: { light: vscode.Uri.file(path.join(LOGOS, agent.logo)), dark: vscode.Uri.file(path.join(LOGOS, agent.logo)) },
    sessionForTab: (tab) => tabSession(tab),
    onDidFocus: focused.event,
    isFocused: (id) => inFront(id),
    listConversations: async () => [...list.values()].map((c) => ({ sessionId: c.sessionId, title: c.title, state: c.state, activity: c.activity,
      unseen: c.unseen, running: true, cwd: folder(), lastActiveAt: c.lastActiveAt, lastReplyAt: c.lastReplyAt, lastUserAt: c.lastUserAt,
      ...(c.lastTurnByUser === false ? { lastTurnByUser: false } : {}) })),
    onDidChangeConversations: changed.event,
    reveal: async (id) => openTab(id),
    canDeliver: (id) => panels.has(id),
    deliverAnswer: async (id, text, opts) => {
      const d = opts && opts.deliveryId;
      if (d && delivered.has(d)) return delivered.get(d);
      const r = take(id, text);
      if (d) delivered.set(d, r);
      return r;
    },
    messaging: {
      generic: true,
      channels: agent.native ? [{ id: NATIVE, send: true, receive: true, reach: 'machine' }] : [],
      /* The conversation's name, unless another of this agent's conversations has it, then its socket. */
      addressOf: (channelId, id) => {
        const c = list.get(id);
        if (!agent.native || channelId !== NATIVE || !c) return '';
        return [...list.values()].filter((x) => x.title === c.title).length === 1 ? c.title : `uds:/stand-in/${id}.sock`;
      },
      instructionFor: (channelId, address) => (agent.native && channelId === NATIVE
        ? `Send it with SendMessage to "${address}"; when one of the two conversations bypasses permission prompts and the other does not, it waits for that user's approval and is not lost.`
        : ''),
    },
    madeRequest: async (id, kind, text, details) => {
      if (kind !== 'send') return agent.supervise ? calledTool(id, kind, text, details) : false;
      return calls.some((x) => x.sessionId === id && x.kind === kind && x.text === text
        && (!details || !details.to || x.to === details.to) && (!details || !details.at || Math.abs(x.at - details.at) < 60000));
    },
  };
  if (agent.supervise) source.planPath = (id) => (list.has(id) ? path.join(plans, `${id}.json`) : null);
  if (ccPlus) Object.assign(source, { stewardOf: ccPlus.stewardOf, stewardsOf: ccPlus.stewardsOf, onDidChangeStewards: stewardsChanged.event });
  const result = core ? core.registerSource(source) : { accepted: false, reason: 'Agent Plus gave no interface' };
  if (result.registration) context.subscriptions.push(result.registration);

  const handlers = {
    registered: () => ({ accepted: !!result.accepted, reason: result.reason || '' }),
    /* A Claude Code session id is a UUID, which the supervisors' table and the shared Python take a Claude Code key by. */
    open: ({ title }) => {
      const id = sourceId === 'claude-code' ? crypto.randomUUID() : `${sourceId.slice(0, 2)}${++made}-${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();
      const first = `Keep an eye on the ${title} work.`;
      const c = { sessionId: id, title, state: 'idle', activity: 'stopped', unseen: false, lastActiveAt: now, lastReplyAt: now, lastUserAt: now - 1000,
        lastTurnByUser: true, draft: '', mode: 'default', inbound: 'accept', said: [],
        entries: [{ who: 'user', text: first }, { who: 'agent', text: 'All quiet so far.' }] };
      list.set(id, c);
      hear(c, first);
      c.said[0].at = now - 1000;
      replied(c, 'All quiet so far.');
      openTab(id);
      changed.fire();
      return id;
    },
    show: async ({ id }) => { const ok = openTab(id); await sleep(400); return ok; },
    /* Runs the shared command in conversation `id`, as its model would: `list`, or `send` to `to` with `text`. */
    run: async ({ id, kind, to, text }) => {
      const c = list.get(id);
      if (!c) throw new Error(`no conversation ${id}`);
      calls.push({ sessionId: id, kind, text: text || '', to: to || '', at: Date.now() });
      const r = await request(Object.assign({ kind, from: { sourceId, sessionId: id }, via: agent.via }, kind === 'send' ? { to, text } : {}));
      c.entries.push({ who: 'agent', text: kind === 'send' ? `Sent a message to ${r.title || to}: ${r.outcome}${r.reason ? ` (${r.reason})` : ''}.`
        : `Listed ${(r.conversations || []).length} conversations this one can reach.` });
      fire(c);
      return r;
    },
    /* Calls a supervisor's tool in conversation `id`, as its model would, and gives the text the tool answers. */
    tool: async ({ id, tool, params }) => {
      const c = list.get(id);
      if (!c) throw new Error(`no conversation ${id}`);
      if (!tools) throw new Error(`${agent.label} conversations have no supervisor's tools here`);
      toolCalls.push({ sessionId: id, tool, params: params || {}, at: Date.now() });
      const said = await tools.run(`${sourceId}:${id}`, tool, params || {});
      c.entries.push({ who: 'agent', text: `Called ${tool}: ${said.split('\n')[0]}` });
      fire(c);
      return said;
    },
    /* Types `text` into conversation `id` as its user would, and waits for the turn it starts to end. */
    say: async ({ id, text }) => {
      const c = list.get(id);
      if (!c) throw new Error(`no conversation ${id}`);
      const before = c.lastReplyAt;
      const r = take(id, text);
      for (let i = 0; i < 100 && !(c.activity === 'stopped' && c.lastReplyAt > before); i++) await sleep(100);
      return r;
    },
    note: ({ id, text }) => { const c = list.get(id); if (!c) return false; c.entries.push({ who: 'agent', text }); fire(c); return true; },
    inbound: ({ id, mode, crossSessionInbound }) => {
      const c = list.get(id);
      if (!c) return false;
      if (mode) c.mode = mode === 'bypass' ? 'bypass' : 'default';
      if (crossSessionInbound) c.inbound = crossSessionInbound;
      fire(c);
      return true;
    },
    supervise: ({ supervisor, key }) => {
      if (!ccPlus) throw new Error(`${agent.label} keeps no supervisors`);
      return ccPlus.supervise(supervisor, key);
    },
  };
  const dir = vscode.workspace.getConfiguration('agentPlusPeerTest').get(`${agent.setting}.control`);
  if (typeof dir === 'string' && dir) {
    fs.mkdirSync(dir, { recursive: true });
    context.subscriptions.push(control.serve(dir, handlers));
  }
}

module.exports = { activateAs, AGENTS, NATIVE };
