// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations (docs/protocol.md, "Messages between conversations"): which channel a message from
 * one conversation to another goes on, the count of messages each pair has sent in a row, and the requests that the
 * plugins' shared Python (shared/plugin/hooks/messaging.py) writes in the shared folder for a conversation to list the
 * conversations it can reach or to send one a message.
 *
 * A source takes part by listing 'messages' in its features and giving `messaging` ({ generic, channels, addressOf,
 * instructionFor }) and `madeRequest(sessionId, kind, text)`. Agent Plus's own channel, 'agent-plus', sends through
 * deliver() and takes the source's canDeliver and deliverAnswer to receive. A native channel is one an agent has of its
 * own, such as Claude Code's SendMessage; Agent Plus never sends on one, it tells the sender's model how.
 *
 * Any window can take a request, by renaming <key>.json to <key>.claimed, as long as the sender's source is registered
 * in it: that is the source that has to confirm the conversation made the request. A window that shows the sender takes
 * it at once and the others after CLAIM_LATER_MS. It writes <key>.result.json and removes <key>.claimed.
 *
 * No editor API here: the tests load this file directly.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sources = require('./sources');
const line = require('./message-line');
const { writeAtomic, privateDir } = require('./files');

const DIR = 'messages';
const FORMAT = 1;
const GENERIC = 'agent-plus';
const KEY = /^[0-9a-z]{12,40}$/;
const PAIRS = 'pairs.json';
/* The longest text a message carries: deliver() takes 20000 characters, and the first line goes before the text. */
const MAX_TEXT = 19000;
const DEFAULT_MAX = 5;
const CLAIM_LATER_MS = 2000;
/* How long the sender's source has to confirm a request: an agent writes the call to its record a moment after making
   it, so a source may read the record again until it appears. */
const VERIFY_MS = 10000;
/* A request this old was given up on by whoever wrote it (messaging.py withdraws one at 15 seconds). */
const LATE_MS = 20000;
/* Files in the folder left behind, such as an answer nobody read, are removed after this long. */
const KEEP_MS = 10 * 60e3;
const MAX_LIST = 100;
const MAX_CHANNELS = 16;
const MAX_ADDRESS = 500;
const MAX_INSTRUCTION = 1000;
const MAX_REASON = 300;
/* The count of each pair: kept for a week after its last message, at most MAX_PAIRS of them. */
const PAIRS_KEEP_MS = 7 * 24 * 3600e3;
const MAX_PAIRS = 1000;
const LOCK_STALE_MS = 10000;
const LOCK_WAIT_MS = 2000;

const keyOf = (sourceId, sessionId) => `${sourceId}:${sessionId}`;
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/* The source's `messaging`, read once, with every part checked, or null when the source does not list 'messages' or
   gives no object. A part missing, or one that throws when read or called, counts as absent. */
function messagingOf(source) {
  if (!source || !sources.supports(source, 'messages')) return null;
  const m = sources.get(source, 'messaging');
  if (!m || typeof m !== 'object') return null;
  const raw = sources.get(m, 'channels');
  const channels = [];
  let n = 0;
  try { n = Array.isArray(raw) ? Math.min(raw.length, MAX_CHANNELS) : 0; } catch (_) { n = 0; }
  for (let i = 0; i < n; i++) {
    const c = sources.get(raw, i);
    const id = sources.get(c, 'id'), reach = sources.get(c, 'reach');
    if (!sources.usableId(id) || id === GENERIC || (reach !== 'machine' && reach !== 'remote')) continue;
    if (channels.some((x) => x.id === id)) continue;
    channels.push({ id, send: sources.get(c, 'send') === true, receive: sources.get(c, 'receive') === true, reach });
  }
  const text = (name, args, max) => {
    const v = sources.call(m, name, args, '');
    return typeof v === 'string' ? clip(v, max) : '';
  };
  return {
    generic: sources.get(m, 'generic') === true,
    channels,
    addressOf: (channelId, sessionId) => text('addressOf', [channelId, sessionId], MAX_ADDRESS),
    instructionFor: (channelId, address) => text('instructionFor', [channelId, address], MAX_INSTRUCTION),
  };
}

/* Whether a source takes messages on Agent Plus's channel: it lists 'messages', so it tells them from the user's own,
   and it can be handed text to type. */
const receivesGeneric = (source) => !!source && sources.supports(source, 'messages')
  && typeof sources.get(source, 'deliverAnswer') === 'function' && typeof sources.get(source, 'canDeliver') === 'function';

/*
 * Which channel a message from conversation `from` to conversation `to` goes on. Each is { sourceId, sessionId,
 * source, label }, `source` null when that agent's extension is not registered in this window.
 *
 * The first channel of the sender's own list that it sends on, the receiver receives on, that reaches within this
 * machine, and on which the receiver gives an address now: { channel, address, instruction }, the instruction being the
 * sender's sentence on how to send there. Otherwise Agent Plus's channel, { channel: 'agent-plus' }, when the sender's
 * extension has given its model the shared command and the receiver takes messages on it; a receiver whose extension
 * is not registered here may, and the window that has it open says if it does not. Otherwise { channel: '', reason }.
 */
function route(from, to) {
  const mine = messagingOf(from.source);
  if (!mine) return { channel: '', reason: `${from.label || from.sourceId}'s extension does not send messages to other conversations; it may need updating` };
  const theirs = to.source ? messagingOf(to.source) : null;
  for (const c of mine.channels) {
    if (!c.send || c.reach !== 'machine' || !theirs) continue;
    const there = theirs.channels.find((x) => x.id === c.id);
    if (!there || !there.receive || there.reach !== 'machine') continue;
    const address = theirs.addressOf(c.id, to.sessionId);
    if (!address) continue;
    const instruction = mine.instructionFor(c.id, address);
    if (instruction) return { channel: c.id, address, instruction };
  }
  if (!mine.generic) return { channel: '', reason: `${from.label || from.sourceId}'s extension has not given its model the command that sends messages` };
  if (to.source && !receivesGeneric(to.source)) {
    return { channel: '', reason: `${to.label || to.sourceId}'s extension does not take messages from other conversations; it may need updating` };
  }
  return { channel: GENERIC };
}

/* ── The count of each pair ── */

const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
function readPairs(home) {
  let d = {};
  try { d = JSON.parse(fs.readFileSync(path.join(home, DIR, PAIRS), 'utf8')); } catch (_) { d = {}; }
  if (!d || typeof d !== 'object' || (d.format !== undefined && d.format !== FORMAT)) d = {};
  const max = Number.isInteger(d.max) && d.max >= 1 ? d.max : DEFAULT_MAX;
  const pairs = (Array.isArray(d.pairs) ? d.pairs : []).filter((p) => p && typeof p.a === 'string' && typeof p.b === 'string')
    .map((p) => ({ a: p.a, b: p.b, n: count(p.n), reset: count(p.reset), at: count(p.at) }));
  return { max, pairs };
}

/* Runs `fn` holding <pairs.json>.lock, a directory as shared/plugin/hooks/messaging.py makes it. A lock older than
   LOCK_STALE_MS was left by a process that died; one still held after LOCK_WAIT_MS is gone round, rather than holding
   a message up. */
async function withLock(home, fn, { now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const lock = path.join(home, DIR, `${PAIRS}.lock`);
  const end = now() + LOCK_WAIT_MS;
  let held = false;
  try { privateDir(path.join(home, DIR)); } catch (_) { /* the write below says so */ }
  for (;;) {
    try { fs.mkdirSync(lock); held = true; break; } catch (e) {
      if (!e || e.code !== 'EEXIST') break;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) { fs.rmdirSync(lock); continue; } } catch (_) { /* gone meanwhile */ }
    }
    if (now() >= end) break;
    await wait(20);
  }
  try { return fn(); } finally { if (held) { try { fs.rmdirSync(lock); } catch (_) { /* removed as stale */ } } }
}

function writePairs(home, d) {
  writeAtomic(path.join(home, DIR, PAIRS), JSON.stringify({ format: FORMAT, max: d.max, pairs: d.pairs }), 0o600);
}

/*
 * Counts one message between conversations `a` and `b` (keys) unless the pair has reached its limit. `userAt` is the
 * latest time the user wrote in either; one later than the pair's `reset` starts its count again. Resolves to
 * { counted, n, max }: `n` the messages in a row with this one, or as many as there were when it was not counted.
 */
function countMessage(home, a, b, userAt, at = Date.now()) {
  return withLock(home, () => {
    const d = readPairs(home);
    d.pairs = d.pairs.filter((p) => at - p.at < PAIRS_KEEP_MS);
    let e = d.pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (!e) { e = { a, b, n: 0, reset: 0, at }; d.pairs.push(e); }
    if (userAt > e.reset) { e.n = 0; e.reset = userAt; }
    if (e.n >= d.max) return { counted: false, n: e.n, max: d.max };
    e.n += 1;
    e.at = at;
    d.pairs = d.pairs.sort((x, y) => x.at - y.at).slice(-MAX_PAIRS);
    try { writePairs(home, d); } catch (_) { /* counted for this message only */ }
    return { counted: true, n: e.n, max: d.max };
  });
}

/* Takes back the count of a message that did not get there. */
function giveBack(home, a, b) {
  return withLock(home, () => {
    const d = readPairs(home);
    const e = d.pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (!e || e.n <= 0) return false;
    e.n -= 1;
    try { writePairs(home, d); } catch (_) { return false; }
    return true;
  });
}

/* Writes the limit where steward-send-guard.py reads it. */
function writeMax(home, max) {
  return withLock(home, () => {
    const d = readPairs(home);
    if (d.max === max && fs.existsSync(path.join(home, DIR, PAIRS))) return false;
    d.max = max;
    writePairs(home, d);
    return true;
  });
}

/* Why a message was not sent: the pair is at its limit. Python's messaging.limit_reason() says the same. */
const limitReason = (n, max, other) => `this conversation and "${other}" have sent each other ${n} message${n === 1 ? '' : 's'} in a row `
  + 'since the user last wrote in either of them. Once the user writes in either conversation, messages can go again. '
  + `The limit is the agentPlus.messages.maxInARow setting, now ${max}`;

/* ── Requests ── */

const file = (dir, key, ext) => path.join(dir, key + ext);
function readRequest(dir, name) {
  let r;
  try { r = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (_) { return null; }
  const key = name.slice(0, -'.json'.length);
  if (!r || typeof r !== 'object' || r.key !== key || !Number.isInteger(r.format) || r.format < 1 || r.format > FORMAT) return null;
  if (r.kind !== 'send' && r.kind !== 'list') return null;
  const from = r.from || {};
  if (!sources.usableId(from.sourceId) || !sources.usableId(from.sessionId)) return null;
  return { key, kind: r.kind, from: { sourceId: from.sourceId, sessionId: from.sessionId }, to: typeof r.to === 'string' ? r.to : '',
    text: typeof r.text === 'string' ? r.text : '', at: Number.isFinite(r.at) ? r.at : 0, via: r.via === 'tool' ? 'tool' : 'command' };
}

/* `key` as { sourceId, sessionId }, split at its first colon, or null. */
function parseKey(key) {
  const s = typeof key === 'string' ? key.trim() : '';
  const i = s.indexOf(':');
  if (i < 0) return null;
  const sourceId = s.slice(0, i), sessionId = s.slice(i + 1);
  return sources.usableId(sourceId) && sources.usableId(sessionId) ? { sourceId, sessionId } : null;
}

/* Resolves to `p`'s value, or `fallback` once `ms` have passed or when it rejects. */
function within(p, ms, fallback, later = setTimeout, cancel = clearTimeout) {
  let t = null;
  return Promise.race([Promise.resolve(p).catch(() => fallback), new Promise((r) => { t = later(() => r(fallback), ms); })])
    .finally(() => cancel(t));
}

/*
 * The source's madeRequest, read once, as a function (sessionId, kind, text, details) that resolves to true only when
 * the source answers `true`, or a promise of it, within `ms`; any other answer, a throw, a rejection or no answer in
 * time is false. Null when the source gives no madeRequest. src/confirm-request.js asks it the same way.
 */
function madeRequestOf(source, { ms = VERIFY_MS, later = setTimeout, cancel = clearTimeout } = {}) {
  const made = sources.get(source, 'madeRequest');
  if (typeof made !== 'function') return null;
  return (sessionId, kind, text, details) => within(Promise.resolve().then(() => made.call(source, sessionId, kind, text, details)),
    ms, false, later, cancel).then((v) => v === true);
}

/*
 * What one window does with the requests. `registry` holds the registered sources; `deliver(target)` is deliver() with
 * the record marked as a message; `index()` gives every conversation this window knows of, on this machine, as
 * [{ sourceId, sessionId, title, label, open, running, lastActiveAt, lastUserAt }]; `showsSender(sourceId, sessionId)`
 * whether this window shows that conversation; `max()` the limit; `claiming()` whether this window may take requests
 * now (not in Restricted Mode, not closing).
 */
function createMessages({ home, registry, deliver, index = () => [], showsSender = () => false, max = () => DEFAULT_MAX,
  claiming = () => true, say = () => {}, now = Date.now, claimLaterMs = CLAIM_LATER_MS, verifyMs = VERIFY_MS,
  later = setTimeout, cancel = clearTimeout }) {
  const dir = path.join(home, DIR);
  const handling = new Set();
  /* request file -> the timer that looks at it again once the other windows' wait is over */
  const timers = new Map();
  let closed = false;

  const answer = (key, result) => {
    try { writeAtomic(file(dir, key, '.result.json'), JSON.stringify(Object.assign({ format: FORMAT, key, at: now() }, result)), 0o600); }
    catch (e) { say(`message ${key}: the answer could not be written: ${(e && e.message) || e}`); }
    try { fs.unlinkSync(file(dir, key, '.claimed')); } catch (_) { /* already gone */ }
  };
  const find = (list, sourceId, sessionId) => list.find((c) => c.sourceId === sourceId && c.sessionId === sessionId) || null;
  const party = (list, sourceId, sessionId) => {
    const source = registry.get(sourceId);
    const known = find(list, sourceId, sessionId);
    return { sourceId, sessionId, source, label: (source && sources.labelOf(source)) || (known && known.label) || sourceId,
      title: line.cleanTitle(known && known.title, sessionId), lastUserAt: (known && known.lastUserAt) || 0, known };
  };

  async function send(r) {
    const refused = (reason) => ({ outcome: 'refused', reason });
    const list = index();
    const from = party(list, r.from.sourceId, r.from.sessionId);
    const target = parseKey(r.to);
    if (!target) return refused('say which conversation to send to as <source id>:<session id>, as the list gives it');
    if (target.sourceId === from.sourceId && target.sessionId === from.sessionId) return refused('a conversation cannot send a message to itself');
    const text = r.text;
    if (!text.trim()) return refused('the message is empty');
    if (text.length > MAX_TEXT) return refused(`the message is ${text.length} characters long; at most ${MAX_TEXT} fit`);
    const made = madeRequestOf(from.source, { ms: verifyMs, later, cancel });
    if (!made) return refused(`${from.label}'s extension cannot confirm that this conversation asked to send it`);
    if (!(await made(from.sessionId, 'send', text, { to: r.to.trim(), at: r.at, via: r.via }))) {
      return refused(`${from.label} found no record that this conversation asked to send this message, so it was not sent; send it from the conversation itself, `
        + 'with the command or tool, and the text in the call');
    }
    const to = party(list, target.sourceId, target.sessionId);
    const way = route(from, to);
    if (way.channel && way.channel !== GENERIC) return { outcome: 'native', reason: '', channel: way.channel, instruction: way.instruction, to: keyOf(to.sourceId, to.sessionId), title: to.title };
    if (!way.channel) return refused(way.reason);
    const body = line.compose({ title: from.title, sourceId: from.sourceId, sessionId: from.sessionId, text });
    if (!body) return refused('this conversation\'s id cannot be named in a message');
    const a = keyOf(from.sourceId, from.sessionId), b = keyOf(to.sourceId, to.sessionId);
    const counted = await countMessage(home, a, b, Math.max(from.lastUserAt, to.lastUserAt), now());
    if (!counted.counted) return Object.assign(refused(limitReason(counted.n, counted.max, to.title)), { to: b, title: to.title, count: counted.n, max: counted.max });
    const got = await deliver({ sourceId: to.sourceId, sessionId: to.sessionId, text: body });
    const outcome = sources.get(got, 'outcome'), reason = sources.get(got, 'reason');
    if (outcome === 'notReceived') await giveBack(home, a, b);
    return { outcome: typeof outcome === 'string' ? outcome : 'uncertain', reason: clip(reason, MAX_REASON), to: b, title: to.title,
      count: outcome === 'notReceived' ? counted.n - 1 : counted.n, max: counted.max };
  }

  function listFor(r) {
    const list = index();
    const from = party(list, r.from.sourceId, r.from.sessionId);
    const out = [];
    for (const c of list) {
      if ((c.sourceId === from.sourceId && c.sessionId === from.sessionId) || !(c.open || c.running)) continue;
      const to = party(list, c.sourceId, c.sessionId);
      const way = route(from, to);
      out.push(Object.assign({ key: keyOf(c.sourceId, c.sessionId), title: to.title, agent: to.label, open: !!c.open, running: !!c.running,
        lastActiveAt: c.lastActiveAt || 0, channel: way.channel }, way.instruction ? { instruction: way.instruction } : {}, way.reason ? { reason: way.reason } : {}));
    }
    out.sort((x, y) => (x.open === y.open ? y.lastActiveAt - x.lastActiveAt : x.open ? -1 : 1));
    return { outcome: 'listed', reason: '', conversations: out.slice(0, MAX_LIST).map(({ lastActiveAt, ...c }) => c), max: max() };
  }

  async function handle(r) {
    let result;
    try { result = r.kind === 'list' ? listFor(r) : await send(r); } catch (e) {
      result = { outcome: 'refused', reason: clip(String((e && e.message) || e), MAX_REASON) };
    }
    say(`message ${r.key} (${r.kind} from ${keyOf(r.from.sourceId, r.from.sessionId)}${r.kind === 'send' ? ` to ${r.to}` : ''}): ${result.outcome}`
      + (result.reason ? ` (${result.reason})` : ''));
    answer(r.key, result);
  }

  const takes = (sourceId) => sources.supports(registry.get(sourceId), 'messages');
  function pump() {
    if (closed) return;
    let may = false;
    try { may = claiming() === true; } catch (_) { may = false; }
    if (!may) return;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return; }
    for (const n of names) {
      if (!n.endsWith('.json') || n.endsWith('.result.json') || !KEY.test(n.slice(0, -5)) || handling.has(n)) continue;
      const r = readRequest(dir, n);
      if (!r || !takes(r.from.sourceId)) continue;
      const age = now() - r.at;
      if (age > LATE_MS) {
        try { fs.renameSync(path.join(dir, n), file(dir, r.key, '.claimed')); fs.unlinkSync(file(dir, r.key, '.claimed')); } catch (_) { /* another window took it */ }
        continue;
      }
      let shows = false;
      try { shows = showsSender(r.from.sourceId, r.from.sessionId) === true; } catch (_) { shows = false; }
      if (!shows && age < claimLaterMs) {
        if (!timers.has(n)) timers.set(n, later(() => { timers.delete(n); pump(); }, claimLaterMs - age + 50));
        continue;
      }
      try { fs.renameSync(path.join(dir, n), file(dir, r.key, '.claimed')); } catch (_) { continue; }
      handling.add(n);
      handle(r).finally(() => { handling.delete(n); });
    }
  }

  /* Removes what was left behind: answers nobody read, requests a closed window had taken. */
  function sweep() {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return 0; }
    let gone = 0;
    for (const n of names) {
      if (n === PAIRS || n.startsWith(`${PAIRS}.`)) continue;
      try { if (now() - fs.statSync(path.join(dir, n)).mtimeMs > KEEP_MS) { fs.unlinkSync(path.join(dir, n)); gone++; } } catch (_) { /* removed meanwhile */ }
    }
    return gone;
  }

  return {
    dir, pump, sweep, handling: () => handling.size,
    dispose() { closed = true; for (const t of timers.values()) cancel(t); timers.clear(); },
  };
}

/* A request as messaging.py writes it, for the tests and for a caller in JavaScript. */
function writeRequest(home, request, at = Date.now()) {
  const dir = path.join(home, DIR);
  privateDir(dir);
  const key = at.toString(16) + crypto.randomBytes(6).toString('hex');
  writeAtomic(path.join(dir, `${key}.json`), JSON.stringify(Object.assign({ format: FORMAT, via: 'command' }, request, { key, at })), 0o600);
  return key;
}

module.exports = { DIR, FORMAT, GENERIC, PAIRS, MAX_TEXT, DEFAULT_MAX, CLAIM_LATER_MS, VERIFY_MS, LATE_MS, KEEP_MS, MAX_LIST,
  messagingOf, receivesGeneric, route, readPairs, countMessage, giveBack, writeMax, limitReason, parseKey, madeRequestOf, createMessages, writeRequest };
