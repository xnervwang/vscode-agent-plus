// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Supervisors of any agent in the stand-ins of test/vscode/peers.js (docs/protocol.md, "Supervisors in any agent"), in
 * two parts:
 *
 *   tools()            the supervise_* tools a Codex or OpenCode stand-in's model calls. supervise_relay and
 *                      supervise_manage write a request into Claude Code Plus's relay folder with the fields
 *                      shared/plugin/hooks/supervising.py writes, wait for its answer as wait_for() does, and say the
 *                      result in describe()'s words; supervise_peek gives the text peeking.py gives, in its shape: the
 *                      title line, the state, the plan's open rows and the latest reply after the user's last message.
 *   claudeCodePlus()   the part of Claude Code Plus the Claude Code stand-in plays. It keeps the supervisors' table and
 *                      writes it as stewards.json version 5, with the plan path Agent Plus's planPathOf() gives for each
 *                      other agent's conversation; it takes each request in the relay folder, has the supervisor's own
 *                      agent confirm it through confirmRequest() and carries out send, take and drop; and it tells a
 *                      lead, through deliver(), when a conversation it leads finishes a turn the lead's message started,
 *                      or a turn the user started by typing in it directly while an open row of the lead's own plan
 *                      names it (src/steward-view.js of Claude Code Plus, which words the typed turn so for its own
 *                      conversations only; the stand-in words it so for every agent's).
 *
 * The first line of a message a supervisor passes on comes from src/supervisor-line.js of the Agent Plus installed in
 * the window. An Agent Plus without that file has no supervisors of other agents, and then only the table is kept.
 * What a turn said and replied is read where peeking.py reads it: a Claude Code conversation's transcript under
 * ~/.claude/projects, and for another agent's the <session id>.reply.json beside the plan the table records.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE = 'claude-code';
/* steward_table.py: a Claude Code session id as any agent's plugin matches it, and another agent's key. */
const CLAUDE_ID = /^[0-9A-Fa-f][0-9A-Fa-f-]{7,}$/;
const KEY = /^([a-z0-9][a-z0-9-]{0,63}):([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/;
const LABELS = { 'opencode-plus': 'OpenCode Agent Plus', codex: 'Codex Plus' };
const OTHER_SOURCES = ['opencode-plus', 'codex'];
const OPEN_STATES = ['discussing', 'todo', 'doing', 'waiting', 'parked'];
const TOOLS = { relay: 'supervise_relay', manage: 'supervise_manage', 'take-lead': 'supervise_take_lead', 'hand-over': 'supervise_hand_over' };
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };
/* How a notice or a hand-off begins (docs/protocol.md, "Notices and hand-offs"). */
const NOTICE_HEADS = ['Supervisor notice from ', 'Steward notice from ', 'Handoff from '];
const NOTICE_HEAD = 'Supervisor notice from Claude Code Plus';
const TAIL_TOOLS = 'Read one with supervise_peek only if you need its latest reply. If none of it needs the user, reply with a single dash.';
const TAIL_CLAUDE = 'Read one with the supervisor skill\'s steward-peek.py only if you need its latest reply. If none of it needs the user, reply with exactly [[quiet]] or a single dash.';
/* supervising.py's waits and words. */
const WAIT_MS = 15000, RELAY_CLAIMED_MS = 50000, CLAIMED_MS = 25000, POLL_MS = 250;
const SENT_OTHER = 'Sent: it reached the conversation as the user\'s message.';
const SENT_CLAUDE = 'Sent: it was typed into the conversation\'s message input and sent as the user\'s message.';
const DRAFTED = 'Not sent: the text was left in the conversation\'s message input as a draft.';
const SAID = { notReceived: 'Not sent', uncertain: 'Unclear whether it was sent', refused: 'Not sent', queued: 'Queued, not sent yet' };
const UNTAKEN = `no VS Code window took the request within ${WAIT_MS / 1000} seconds. A supervisor outside Claude Code acts through Claude Code Plus, `
  + 'so it needs Claude Code Plus installed on this machine and open in a VS Code window.';
/* Claude Code Plus takes a change of a list from another agent's supervisor only within this time of the user's last
   message there (its src/relay.js SAID_MS). */
const SAID_MS = 30 * 60000;
const MAX_SAID = 200;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isNotice = (text) => typeof text === 'string' && NOTICE_HEADS.some((h) => text.replace(/^\s+/, '').startsWith(h));

/* (source id, session id) of a key, a Claude Code session id on its own included, or null. */
function parse(k) {
  if (typeof k !== 'string') return null;
  if (CLAUDE_ID.test(k)) return [CLAUDE, k.toLowerCase()];
  const m = KEY.exec(k);
  return m ? [m[1], m[2]] : null;
}
/* The key the table uses: a Claude Code conversation's bare session id in lower case, another agent's
   "<source id>:<session id>"; '' for what is not a key (steward_table.managed_id). */
function keyOf(k) {
  const p = parse(typeof k === 'string' ? k.trim() : k);
  if (!p) return '';
  if (p[0] === CLAUDE) return CLAUDE_ID.test(p[1]) ? p[1].toLowerCase() : '';
  return `${p[0]}:${p[1]}`;
}
const split = (k) => { const p = parse(k) || ['', '']; return { sourceId: p[0], sessionId: p[1] }; };
const isOther = (k) => { const p = parse(k); return !!p && p[0] !== CLAUDE; };

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
/* Claude Code Plus's plugin data folder, where stewards.json and the relay folder are (steward_table.claude_data_dir). */
const dataDir = () => path.join(claudeDir(), 'plugins', 'data', 'agent-work-plan-claude-code-extras');
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
};

/* The table as written: steward key -> entry, and the leads. */
const tableNow = () => { const t = readJson(path.join(dataDir(), 'stewards.json')); return { stewards: (t && t.stewards) || {}, leads: (t && t.leads) || {} }; };
const onListOf = (t, s, k) => !!t.stewards[s] && (t.stewards[s].manages || []).includes(k);
const leadIn = (t, k) => { const l = t.leads[k]; return l && l.lead && onListOf(t, l.lead, k) ? l.lead : ''; };
const titleIn = (t, k) => { for (const e of Object.values(t.stewards)) if (e.names && e.names[k]) return e.names[k]; return ''; };
const pathIn = (t, k) => { for (const e of Object.values(t.stewards)) if (e.paths && e.paths[k]) return e.paths[k]; return ''; };

/* Every report of the windows' attention files, as items. */
function attention() {
  const dir = path.join(os.homedir(), '.agent-work-plan', 'attention');
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch (_) { return []; }
  return names.flatMap((n) => { const d = readJson(path.join(dir, n)); return d && Array.isArray(d.items) ? d.items : []; });
}
const reportsOf = (k) => { const { sourceId, sessionId } = split(k); return attention().filter((it) => it.sourceId === sourceId && it.sessionId === sessionId); };
const userAtOf = (k) => Math.max(0, ...reportsOf(k).map((it) => Number(it.lastUserAt) || 0));
function stateWords(k) {
  const r = reportsOf(k).sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0))[0];
  if (!r) return 'not open in any VS Code window';
  return r.activity === 'working' ? 'working' : r.activity === 'waiting' ? 'waiting for the user' : 'idle';
}

/* A plan's open rows as peeking.plan_lines() gives them. */
function planLines(file) {
  const plan = readJson(file);
  if (!plan) return ['(no work plan)'];
  const out = [];
  const walk = (nodes, prefix) => (Array.isArray(nodes) ? nodes : []).forEach((n, i) => {
    if (!n || typeof n !== 'object') return;
    const num = `${prefix ? `${prefix}.` : ''}${i + 1}`;
    if (OPEN_STATES.includes(n.state)) out.push(`${num}. [${n.state}] ${n.title || ''}`);
    walk(n.children, num);
  });
  walk(plan.nodes, '');
  return out.length ? out : ['(no open rows)'];
}
/* The texts of a plan's open rows, titles and notes, for finding the conversations they name. */
function openTexts(file) {
  const plan = readJson(file), out = [];
  const walk = (nodes) => (Array.isArray(nodes) ? nodes : []).forEach((n) => {
    if (!n || typeof n !== 'object') return;
    if (OPEN_STATES.includes(n.state)) out.push(`${n.title || ''} ${n.note || ''}`);
    walk(n.children);
  });
  if (plan) walk(plan.nodes);
  return out.join('\n');
}

/* A Claude Code conversation's transcript, and what it wrote after the user's last message (peeking.latest_reply). */
function transcriptOf(id) {
  const dir = path.join(claudeDir(), 'projects');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return ''; }
  for (const n of names) { const f = path.join(dir, n, `${id}.jsonl`); if (fs.existsSync(f)) return f; }
  return '';
}
function latestReply(file) {
  let rows = [];
  try { rows = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()); } catch (_) { return ''; }
  const texts = [];
  for (const l of rows.reverse()) {
    let r = null;
    try { r = JSON.parse(l); } catch (_) { continue; }
    if (!r || typeof r !== 'object') continue;
    const content = r.message && r.message.content;
    if (r.type === 'user' && (typeof content === 'string' ? content.trim() : (content || []).some((b) => b && b.type === 'text'))) break;
    if (r.type === 'assistant') for (const b of [...(content || [])].reverse()) if (b && b.type === 'text' && String(b.text || '').trim()) texts.push(String(b.text).trim());
  }
  return texts.reverse().join('\n\n');
}

/* The words of supervising.py's describe() for the answer `got` to a request of `kind`. */
function said(kind, got, key) {
  if (got.how === 'untaken') return `Not done: ${UNTAKEN}`;
  if (got.how === 'unclear') return `Unclear whether it was done: a VS Code window took the request but gave no answer within ${got.wait / 1000} seconds.`;
  const outcome = String((got.answer && got.answer.outcome) || ''), reason = String((got.answer && got.answer.reason) || '');
  const end = (s) => (/[.?!]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
  if (kind === 'relay') {
    if (outcome === 'submitted') return isOther(key) ? SENT_OTHER : SENT_CLAUDE;
    if (outcome === 'drafted') return DRAFTED;
    return `${SAID[outcome] || 'Not sent'}: ${reason || outcome}`;
  }
  return `${outcome === 'submitted' ? 'Done' : 'Not done'}: ${end(reason || outcome || 'no answer')}`;
}

/* Writes a request into the relay folder and waits for a window to take and answer it (supervising.write_request and
   wait_for). */
async function request(fields, claimedMs) {
  const dir = path.join(dataDir(), 'relay');
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.randomUUID();
  const file = path.join(dir, `${id}.v4.json`), result = path.join(dir, `${id}.result.json`);
  const r = { id, action: fields.action, to: fields.to, text: fields.text, at: Date.now(), steward: fields.caller, ...('term' in fields ? { term: fields.term } : {}),
    seq: 1, caller: fields.caller, via: 'tool', call: fields.call };
  writeJson(file, r);
  const end = Date.now() + WAIT_MS;
  let takenAt = 0;
  for (;;) {
    const answer = readJson(result);
    if (answer) { try { fs.unlinkSync(result); } catch (_) { /* gone */ } return { how: 'answered', answer }; }
    const now = Date.now();
    if (!takenAt && !fs.existsSync(file)) takenAt = now;
    if (takenAt && now >= takenAt + claimedMs) return { how: 'unclear', wait: claimedMs };
    if (!takenAt && now >= end) {
      try { fs.unlinkSync(file); return { how: 'untaken' }; } catch (_) { takenAt = now; }
    }
    await sleep(POLL_MS);
  }
}

/* The supervise_* tools of a Codex or OpenCode stand-in: run(caller, tool, params) gives the text the tool answers,
   for a conversation keyed `caller`. Parameters left out get the shared functions' defaults. */
function tools() {
  const peek = (given) => {
    const k = keyOf(given);
    if (!k) return `Not done: ${given || JSON.stringify(given)} is neither a Claude Code session id nor a key "<source id>:<session id>".`;
    const t = tableNow(), name = titleIn(t, k);
    const title = `title: ${name ? `"${name}"; ` : ''}who set it is not recorded.`;
    if (isOther(k)) {
      const plan = pathIn(t, k);
      const reply = plan ? readJson(plan.replace(/\.json$/, '.reply.json')) : null;
      const text = reply && reply.format === 1 && typeof reply.reply === 'string' ? reply.reply.trim() : '';
      return [`source: ${LABELS[split(k).sourceId] || split(k).sourceId}`, title, `state: ${stateWords(k)}`, 'plan:',
        ...(plan ? planLines(plan) : ['(where its plan is was not recorded; the Supervisor panel records it when the conversation is ticked)']).map((l) => `  ${l}`),
        'latest reply:', text || '(none found)'].join('\n');
    }
    const file = transcriptOf(k);
    return [title, 'state: not running', 'plan:', ...planLines(path.join(dataDir(), `${k}.json`)).map((l) => `  ${l}`),
      'latest reply:', (file && latestReply(file)) || '(none found)'].join('\n');
  };
  const run = async (caller, tool, params = {}) => {
    const p = params || {};
    if (tool === 'supervise_peek') return peek(p.key);
    if (tool === 'supervise_relay') {
      const action = p.action === undefined ? 'send' : p.action;
      const call = { tool, text: p.text, to: p.to, action, asked: !!p.asked };
      if (action !== 'send') return `Not done: the stand-in passes messages on only (action send), not ${action}.`;
      const key = keyOf(p.to);
      if (!key) return `Not done: ${p.to || JSON.stringify(p.to)} is neither a Claude Code session id nor a key "<source id>:<session id>".`;
      if (isOther(key) && !OTHER_SOURCES.includes(split(key).sourceId)) return `Not done: a supervisor cannot send to conversations of ${split(key).sourceId}.`;
      const body = typeof p.text === 'string' ? p.text.trim() : '';
      if (!body) return 'Not done: the message is empty.';
      const t = tableNow(), lead = leadIn(t, key);
      if (onListOf(t, caller, key) && lead && lead !== caller) return `Not sent: "${titleIn(t, key) || key}" is led by ${lead}; you observe it.`;
      const term = t.leads[key] ? Number(t.leads[key].term) || 0 : 0;
      return said('relay', await request({ action: 'send', to: key, text: body, term, caller, call }, RELAY_CLAIMED_MS), key);
    }
    if (tool === 'supervise_manage') {
      const op = p.op, key = p.key === undefined ? '' : p.key, value = p.value === undefined ? '' : p.value;
      const call = { tool, text: '', op, key, value };
      if (!['take', 'drop', 'all', 'new'].includes(op)) return `Not done: there is no op ${JSON.stringify(op)}; it is take, drop, all or new.`;
      let to = '';
      if (op === 'take' || op === 'drop') {
        to = typeof key === 'string' ? key.trim() : '';
        if (!to) return 'Not done: no conversation was named.';
      } else {
        if (!['on', 'off'].includes(value)) return `Not done: op ${op} takes on or off.`;
        to = value;
      }
      return said('manage', await request({ action: op, to, text: '', caller, call }, CLAIMED_MS), '');
    }
    return `Not done: the stand-in has no tool ${tool}.`;
  };
  return { run };
}

/*
 * The part of Claude Code Plus the Claude Code stand-in plays. `core` is Agent Plus's interface, `supLine` its
 * src/supervisor-line.js or null, `own` the stand-in's own conversations ({ list, take(id, text) }), `changed()` fires
 * its onDidChangeStewards.
 */
function claudeCodePlus({ core, supLine, own, changed }) {
  /* supervisor key -> { manages, at }; conversation key -> its lead { lead, term, at }. */
  const sups = new Map(), leads = new Map();
  /* conversation key -> when its supervisor last took it, and the end of the newest turn looked at for notices. */
  const ticked = new Map(), seen = new Map(), toldAt = new Map();
  const timers = [];
  const title = (k) => {
    const { sourceId, sessionId } = split(k);
    if (sourceId === CLAUDE && own.list.has(sessionId)) return own.list.get(sessionId).title;
    const all = core && typeof core.allConversations === 'function' ? core.allConversations() : [];
    const c = (all || []).find((x) => x.sourceId === sourceId && x.sessionId === sessionId);
    return (c && c.title) || '';
  };
  const quoted = (k) => (title(k) ? `"${title(k)}"` : k);
  /* Where conversation `k` keeps its plan: Claude Code Plus's data folder for its own, planPathOf() for another agent's. */
  const planOf = (k) => {
    const { sourceId, sessionId } = split(k);
    if (sourceId === CLAUDE) return path.join(dataDir(), `${sessionId}.json`);
    let p = '';
    try { p = core && typeof core.planPathOf === 'function' ? core.planPathOf(sourceId, sessionId) || '' : ''; } catch (_) { p = ''; }
    return typeof p === 'string' && path.isAbsolute(p) ? p : '';
  };
  const managers = (k) => [...sups].filter(([, e]) => e.manages.includes(k)).map(([s]) => s);
  const leadOf = (k) => { const l = leads.get(k); return l && managers(k).includes(l.lead) ? l.lead : ''; };
  const write = () => {
    const stewards = {}, out = {};
    for (const [s, e] of sups) {
      if (!e.manages.length) continue;
      const paths = {};
      for (const k of e.manages.filter(isOther)) { const p = planOf(k); if (p && path.basename(p) === `${split(k).sessionId}.json`) paths[k] = p; }
      stewards[s] = { manages: e.manages.slice(), at: e.at, title: title(s), names: Object.fromEntries(e.manages.map((k) => [k, title(k) || k])), paths };
    }
    for (const [k, l] of leads) if (leadOf(k)) out[k] = { lead: l.lead, term: l.term, at: l.at, why: 'first' };
    try { writeJson(path.join(dataDir(), 'stewards.json'), { version: 5, stewards, leads: out, tickets: {} }); } catch (_) { /* the table is best effort */ }
    changed();
  };
  const setLead = (k, s) => { const was = leads.get(k); leads.set(k, { lead: s, term: (was ? was.term : 0) + 1, at: Date.now() }); };
  /* Puts `k` on supervisor `s`'s list; a supervisor is never on a list, and `k` gets `s` as its lead when it has none. */
  const add = (s, k) => {
    for (const e of sups.values()) e.manages = e.manages.filter((x) => x !== s);
    const e = sups.get(s) || { manages: [], at: Date.now() };
    sups.set(s, e);
    if (!e.manages.includes(k)) e.manages.push(k);
    if (!leadOf(k)) setLead(k, s);
    ticked.set(k, Date.now());
  };
  const remove = (s, k) => {
    const e = sups.get(s);
    if (!e || !e.manages.includes(k)) return false;
    const led = leadOf(k) === s;
    e.manages = e.manages.filter((x) => x !== k);
    if (led) { const next = managers(k)[0]; if (next) setLead(k, next); else leads.delete(k); }
    return true;
  };
  const isSupervisor = (k) => !!sups.get(k) && sups.get(k).manages.length > 0;
  /* The conversation a manage request names: a key or bare id, or a title given exactly. */
  const named = (given) => {
    const k = keyOf(given);
    if (k) return k;
    const all = core && typeof core.allConversations === 'function' ? core.allConversations() : [];
    const hit = (all || []).filter((c) => c.title === given);
    return hit.length === 1 ? keyOf(`${hit[0].sourceId}:${hit[0].sessionId}`) : '';
  };

  /* The panel's tick: supervisor `supervisorKey`, of any agent, leads `key` from now on. */
  const supervise = (supervisorKey, key) => {
    const s = keyOf(supervisorKey), k = keyOf(key);
    if (!s) throw new Error(`${supervisorKey} is not a conversation's key`);
    if (!k) throw new Error(`${key} is not a conversation's key`);
    if (s === k) throw new Error('a conversation cannot supervise itself');
    if (isSupervisor(k)) throw new Error(`${key} supervises other conversations, so it cannot be on a list`);
    add(s, k);
    setLead(k, s);
    write();
    return true;
  };
  const stewardsOf = (sid, id) => {
    const k = keyOf(`${sid}:${id}`);
    if (!k) return [];
    const lead = leadOf(k);
    return managers(k).sort((a, b) => (a === lead ? -1 : b === lead ? 1 : 0)).map((s) => ({ ...split(s), title: title(s) || s, lead: s === lead }));
  };
  const stewardOf = (sid, id) => { const lead = leadOf(keyOf(`${sid}:${id}`)); return lead ? split(lead) : null; };

  const refused = (reason) => ({ outcome: 'refused', reason });
  /* Sends `text` to conversation `k`: typed into the stand-in's own Claude Code conversation, or through deliver(). */
  const typeInto = async (k, text) => {
    const { sourceId, sessionId } = split(k);
    if (sourceId === CLAUDE) return own.list.has(sessionId) ? own.take(sessionId, text) : { outcome: 'notReceived', reason: 'this window does not show that conversation' };
    return core.deliver({ sourceId, sessionId, text });
  };
  const carry = async (r) => {
    const kind = KIND[r && r.action];
    if (!kind) return refused(`there is no action "${r && r.action}"`);
    const caller = keyOf(r.caller);
    if (!caller) return refused('the request names no supervisor conversation');
    if (isOther(caller)) {
      const { sourceId, sessionId } = split(caller);
      const { tool, text, ...rest } = r.call && typeof r.call === 'object' ? r.call : {};
      let yes = false;
      try { yes = (await core.confirmRequest(sourceId, sessionId, kind, typeof text === 'string' ? text : '', Object.assign(rest, { at: r.at, via: r.via }))) === true; } catch (_) { yes = false; }
      if (!yes) return refused(`${LABELS[sourceId] || sourceId} does not confirm that this supervisor conversation itself called ${TOOLS[kind]} with these parameters in the 5 minutes before the request; only its own call counts`);
    } else if (!own.list.has(caller)) {
      return refused('a Claude Code supervisor\'s transcript is checked only for the stand-in\'s own conversations');
    }
    if (r.action === 'send') {
      const k = keyOf(r.to);
      if (!k || !managers(k).includes(caller)) return refused(`you do not manage ${quoted(k || r.to)}`);
      const lead = leadOf(k);
      if (lead !== caller) return refused(`${quoted(k)} is led by ${lead || 'no supervisor'}; you observe it`);
      const got = await typeInto(k, `${supLine.firstLine({ title: title(caller), key: caller })}\n${r.text}`);
      return { outcome: got.outcome, reason: got.reason || '' };
    }
    if (r.action === 'take' || r.action === 'drop') {
      if (isOther(caller)) {
        const label = LABELS[split(caller).sourceId] || split(caller).sourceId, at = userAtOf(caller);
        const why = !at ? `${label} reports no message the user typed in this supervisor conversation`
          : r.at - at > SAID_MS ? `the latest message the user typed there, as ${label} reports it, is more than 30 minutes older than the request` : '';
        if (why) return refused(`only the user, typing in this supervisor conversation, can change its list. The message before the call does not count: ${why}`);
      }
      const k = named(r.to);
      if (!k) return refused(`no conversation is named ${JSON.stringify(r.to)}`);
      if (r.action === 'take') {
        if (k === caller || isSupervisor(k)) return refused(`${quoted(k)} supervises other conversations, so it cannot be on a list`);
        add(caller, k);
        write();
        return { outcome: 'submitted', reason: 'Ticked.' };
      }
      if (!remove(caller, k)) return refused(`${quoted(k)} is not on your list`);
      write();
      return { outcome: 'submitted', reason: 'Unticked.' };
    }
    return refused(`the peer test's stand-in for Claude Code Plus carries out send, take and drop only, not ${r.action}`);
  };
  let busy = false;
  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      const dir = path.join(dataDir(), 'relay');
      let names = [];
      try { names = fs.readdirSync(dir); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        const held = path.join(dir, `${m[1]}.taken-${process.pid}`);
        try { fs.renameSync(path.join(dir, n), held); } catch (_) { continue; }
        const r = readJson(held);
        let answer;
        try { answer = r ? await carry(r) : refused('the request could not be read.'); } catch (e) { answer = refused(String((e && e.message) || e)); }
        writeJson(path.join(dir, `${m[1]}.result.json`), answer);
        try { fs.unlinkSync(held); } catch (_) { /* gone */ }
      }
    } finally { busy = false; }
  };

  /* The newest finished turn of conversation `k`: when it ended and the last message said there, { text, at }. */
  const lastTurn = (k) => {
    const { sourceId, sessionId } = split(k);
    if (sourceId === CLAUDE) {
      const c = own.list.get(sessionId);
      if (!c || c.activity !== 'stopped') return null;
      return { end: c.lastReplyAt || 0, said: c.said[c.said.length - 1] || null };
    }
    const plan = planOf(k), d = plan ? readJson(plan.replace(/\.json$/, '.reply.json')) : null;
    if (!d || d.format !== 1) return null;
    const list = Array.isArray(d.said) ? d.said : [];
    return { end: Number(d.at) || 0, said: list[list.length - 1] || null };
  };
  /* Whether an open row of supervisor `s`'s own plan names conversation `k`: by its key, its session id or its title. */
  const namedInPlan = (s, k) => {
    const plan = planOf(s), all = plan ? openTexts(plan) : '';
    const t = title(k).trim();
    return !!all && (all.includes(k) || (isOther(k) && all.includes(split(k).sessionId)) || (t.length >= 2 && all.includes(t)));
  };
  let watching = false;
  const watch = async () => {
    if (watching) return;
    watching = true;
    try {
      for (const k of [...leads.keys()]) {
        const lead = leadOf(k), turn = lead ? lastTurn(k) : null;
        if (!turn || !turn.end) continue;
        const from = Math.max(seen.get(k) || 0, ticked.get(k) || 0);
        if (turn.end <= from) continue;
        seen.set(k, turn.end);
        const last = turn.said;
        /* Each message said there is told of once: a later turn another conversation's message starts leaves it last. */
        if (!last || typeof last.text !== 'string' || !(Number(last.at) >= (ticked.get(k) || 0)) || Number(last.at) <= (toldAt.get(k) || 0)) continue;
        toldAt.set(k, Number(last.at));
        const name = title(k) ? `"${title(k)}"` : 'a conversation';
        const sender = supLine.senderOf(last.text);
        let item = '';
        if (sender) {
          if (keyOf(sender.key) === lead) item = `- ${name} (${k}) finished its turn.`;
        } else if (!isNotice(last.text) && !/^\s*Message from "/.test(last.text) && namedInPlan(lead, k)) {
          const first = (last.text.split(/\r?\n/).find((l) => l.trim()) || '').replace(/\s+/g, ' ').trim();
          item = `- ${name} (${k}) finished a turn the user started by typing in it directly, not through you: "${first.length > MAX_SAID ? `${first.slice(0, MAX_SAID)}...` : first}".`;
        }
        if (!item) continue;
        const text = `${NOTICE_HEAD}, not a message from the user. Conversations you manage changed:\n${item}\n${isOther(lead) ? TAIL_TOOLS : TAIL_CLAUDE}`;
        try { await typeInto(lead, text); } catch (_) { /* the next turn may be told */ }
      }
    } finally { watching = false; }
  };
  if (supLine) {
    timers.push(setInterval(() => { pump().catch(() => {}); }, 150));
    timers.push(setInterval(() => { watch().catch(() => {}); }, 1000));
  }
  return { supervise, stewardsOf, stewardOf, dispose: () => { for (const t of timers) clearInterval(t); } };
}

module.exports = { tools, claudeCodePlus, keyOf, isNotice, TOOLS, OTHER_SOURCES };
