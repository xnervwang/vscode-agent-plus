// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * confirmRequest(sourceId, sessionId, kind, text, details) (docs/protocol.md): whether a conversation made a request
 * that a supervisor's tool or command wrote, asked of that conversation's source through its madeRequest, the same way
 * a message is confirmed (src/messages.js). It is for an extension that depends on Agent Plus and takes those requests,
 * when the supervisor is a conversation of another agent.
 *
 * No editor API here: the tests load this file directly.
 */
const sources = require('./sources');
const messages = require('./messages');

/* The kinds of request a source is asked about, each named after the supervisor's tool that makes it. */
const KINDS = Object.freeze(['relay', 'manage', 'take-lead', 'hand-over']);
const MAX_TEXT = 20000;
const MAX_REASON = 200;

/* A frozen copy of `details` with only its fields whose values are strings, finite numbers or booleans; null when it is
   not a plain object or its fields cannot be read. */
function detailsOf(details) {
  if (!details || typeof details !== 'object') return null;
  try {
    if (Array.isArray(details)) return null;
    const proto = Object.getPrototypeOf(details);
    if (proto !== Object.prototype && proto !== null) return null;
    const out = {};
    for (const k of Object.keys(details)) {
      const v = sources.get(details, k);
      if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
        /* defineProperty keeps a field named __proto__ a field. */
        Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
      }
    }
    return Object.freeze(out);
  } catch (_) { return null; }
}

/*
 * The interface's confirmRequest(). `registry` holds the sources registered in this window; `trusted()` is false in
 * Restricted Mode and `closing()` true once the window is closing, and then every request is false. `verifyMs` is how
 * long the source has to answer. The function resolves to a boolean and never rejects.
 */
function create({ registry, trusted, closing, say = () => {}, verifyMs = messages.VERIFY_MS, later = setTimeout, cancel = clearTimeout }) {
  const tell = (m) => { try { say(m); } catch (_) { /* no log */ } };
  return async (sourceId, sessionId, kind, text, details) => {
    const no = (why) => { tell(`confirm request: no, ${why}`); return false; };
    try {
      if (closing()) return no('this window is closing');
      if (!trusted()) return no('Agent Plus confirms nothing in Restricted Mode');
      if (!KINDS.includes(kind)) return no('not a kind of request it confirms');
      if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return no('there is no usable source id and session id');
      if (typeof text !== 'string' || text.length > MAX_TEXT) return no(`the text is not a string of at most ${MAX_TEXT} characters`);
      const fields = detailsOf(details);
      if (!fields) return no('details is not a plain object');
      const what = `${kind} from ${sourceId}:${sessionId}`;
      const source = registry.get(sourceId);
      if (!source) return no(`${what}: no extension in this window registered that source`);
      if (!sources.supports(source, 'supervise')) return no(`${what}: its extension does not list 'supervise'`);
      const made = messages.madeRequestOf(source, { ms: verifyMs, later, cancel });
      if (!made) return no(`${what}: its extension gives no madeRequest`);
      const yes = await made(sessionId, kind, text, fields);
      tell(`confirm request ${what}: ${yes ? 'confirmed' : 'not confirmed'}`);
      return yes;
    } catch (e) {
      let why = 'it failed';
      try { why = String((e && e.message) || e).slice(0, MAX_REASON); } catch (_) { /* an error that cannot be put into words */ }
      return no(why);
    }
  };
}

module.exports = { KINDS, MAX_TEXT, detailsOf, create };
