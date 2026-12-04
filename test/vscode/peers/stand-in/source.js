// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The stand-in extensions of test/vscode/peers.js, one per agent (the folders beside this file), each registering a
 * conversation source as that agent's extension does for messages between conversations (docs/protocol.md, "Messages
 * between conversations"):
 *
 *   claude-code     the shared command and the native channel claude-code-send-message, and the supervisors
 *                   (stewards, stewardList) that its module's supervise() sets
 *   codex           the shared command only, as a tool
 *   opencode-plus   the shared command only, as a tool
 *
 * Each conversation is a webview tab of its own, drawn from what it holds: the user's and the agent's lines, each
 * message from another conversation in a grey box with a bar in the sender's title colour and a label naming the sender,
 * and an input box. Its module reads that page through Playwright.
 *
 * Its module drives it through the control folder its setting names (control.js): open a conversation, run the shared
 * command in one as its model would (a list or send request written to the messages folder as
 * shared/plugin/hooks/messaging.py writes it, its answer waited for as there), and set how a conversation takes
 * messages. madeRequest() confirms a request only when that conversation ran the command with that text.
 *
 * A message from another conversation, known by its first line (src/message-line.js), starts a turn when the
 * conversation is idle, which reports lastTurnByUser false, and leaves lastUserAt alone. One for a conversation that
 * bypasses permission prompts, or whose crossSessionInbound is hold, goes into its input box only; refuse turns it down.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vscode = require('vscode');
const line = require('../../../../src/message-line');
const control = require('../control');
const { barCss, SUPERVISOR_BAR } = require('../colours');
/* The supervisor's purple for the theme in front. */
const supervisorBar = () => { const k = vscode.window.activeColorTheme.kind; return k === 1 || k === 4 ? SUPERVISOR_BAR.light : SUPERVISOR_BAR.dark; };

const NATIVE = 'claude-code-send-message';
const LOGOS = path.join(__dirname, '..', '..', 'source');
const AGENTS = {
  'claude-code': { label: 'Claude Code', setting: 'claudeCode', logo: 'logo-claude.svg', via: 'command', native: true, stewards: true },
  codex: { label: 'Codex', setting: 'codex', logo: 'logo-codex.svg', via: 'tool' },
  'opencode-plus': { label: 'OpenCode', setting: 'opencodePlus', logo: 'logo-opencode.svg', via: 'tool' },
};
/* How long a request waits for a window to take it, and then for its answer: messaging.py's defaults. */
const UNTAKEN_MS = 15000, CLAIMED_MS = 50000;
const REPLY_MS = 1200;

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
  const changed = new vscode.EventEmitter(), focused = new vscode.EventEmitter(), stewardsChanged = new vscode.EventEmitter();
  context.subscriptions.push(changed, focused, stewardsChanged);
  const folder = () => ((vscode.workspace.workspaceFolders || [])[0] || { uri: { fsPath: '' } }).uri.fsPath;

  /* sessionId -> conversation; sessionId -> its tab. */
  const list = new Map(), panels = new Map();
  /* The command runs each conversation made, which madeRequest() looks through. */
  const calls = [];
  /* The deliveries already answered, by their deliveryId, so one handed over twice gets the same outcome. */
  const delivered = new Map();
  /* conversation key -> the claude-code conversation that is its lead supervisor (claude-code only). */
  const stewards = new Map();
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

  const page = (c) => {
    const entries = c.entries.map((e) => {
      if (e.who === 'peer' || e.who === 'supervisor') {
        return `<div class="entry other" data-kind="${e.who}" data-from="${esc(e.from)}" style="border-left-color: ${e.bar}">`
          + `<div class="label">${esc(e.label)}</div><div class="text">${esc(e.text)}</div></div>`;
      }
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
      .other .label { color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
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
      fire(c);
    }, REPLY_MS);
  };

  const take = (id, text) => {
    const c = list.get(id);
    if (!c) return { outcome: 'notReceived', reason: 'no such conversation' };
    const m = line.messageFrom(text);
    if (!m) {
      c.entries.push({ who: 'user', text });
      c.lastUserAt = Date.now();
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
    if (c.activity === 'working') fire(c);
    else turn(c, false, `Read the message from ${m.title}.`);
    return { outcome: 'submitted' };
  };

  const source = {
    protocol: 1,
    id: sourceId,
    label: agent.label,
    extensionId: `agent-plus-test.peer-${sourceId}`,
    features: ['messages', ...(agent.stewards ? ['stewards', 'stewardList'] : [])],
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
    madeRequest: async (id, kind, text, details) => calls.some((x) => x.sessionId === id && x.kind === kind && x.text === text
      && (!details || !details.to || x.to === details.to) && (!details || !details.at || Math.abs(x.at - details.at) < 60000)),
  };
  if (agent.stewards) {
    const leadOf = (sid, id) => stewards.get(`${sid}:${id}`) || null;
    Object.assign(source, {
      stewardOf: (sid, id) => { const s = leadOf(sid, id); return s ? { sourceId: 'claude-code', sessionId: s } : null; },
      stewardsOf: (sid, id) => { const s = leadOf(sid, id); return s ? [{ sourceId: 'claude-code', sessionId: s, title: (list.get(s) || {}).title || s, lead: true }] : []; },
      onDidChangeStewards: stewardsChanged.event,
    });
  }
  const result = core ? core.registerSource(source) : { accepted: false, reason: 'Agent Plus gave no interface' };
  if (result.registration) context.subscriptions.push(result.registration);

  const handlers = {
    registered: () => ({ accepted: !!result.accepted, reason: result.reason || '' }),
    open: ({ title }) => {
      const id = `${sourceId.slice(0, 2)}${++made}-${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();
      list.set(id, { sessionId: id, title, state: 'idle', activity: 'stopped', unseen: false, lastActiveAt: now, lastReplyAt: now, lastUserAt: now - 1000,
        lastTurnByUser: true, draft: '', mode: 'default', inbound: 'accept',
        entries: [{ who: 'user', text: `Keep an eye on the ${title} work.` }, { who: 'agent', text: 'All quiet so far.' }] });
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
      if (!agent.stewards) throw new Error(`${agent.label} keeps no supervisors`);
      if (!list.has(supervisor)) throw new Error(`no conversation ${supervisor}`);
      stewards.set(key, supervisor);
      stewardsChanged.fire();
      return true;
    },
  };
  const dir = vscode.workspace.getConfiguration('agentPlusPeerTest').get(`${agent.setting}.control`);
  if (typeof dir === 'string' && dir) {
    fs.mkdirSync(dir, { recursive: true });
    context.subscriptions.push(control.serve(dir, handlers));
  }
}

module.exports = { activateAs, AGENTS, NATIVE };
