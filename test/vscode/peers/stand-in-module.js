// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A stand-in module of test/vscode/peers.js, of the shape each agent's extension gives in its own
 * test/vscode/peer-harness.js (see README.md in this folder). It plays agent `sourceId` with the stand-in extension in
 * stand-in/<sourceId>/, loaded as a development extension, and drives it through a control folder (control.js) where a
 * real module drives an agent's fake backend.
 *
 * Its model sends as a real one does: it lists the conversations it can reach and then sends the way that row gives.
 * On a native channel it goes no further than the sentence on how to send there, so send() answers
 * { outcome: 'native', via, instruction } for it, and `standIn` tells the runner to accept that. say() types into a
 * conversation as its user would. The Codex and OpenCode stand-ins give a supervisor's members too (manage, relay, peek,
 * lastNotice), whose model calls the supervise_* tool in stand-in/supervising.js; the Claude Code one's supervise()
 * takes a supervisor of any agent (supervisesAnyAgent).
 */
const fs = require('fs');
const path = require('path');
const control = require('./control');
const { until } = require('../lib/window');

const SETTING = { 'claude-code': 'claudeCode', codex: 'codex', 'opencode-plus': 'opencodePlus' };

function standIn(sourceId) {
  const idOf = (key) => {
    const head = `${sourceId}:`;
    if (typeof key !== 'string' || !key.startsWith(head)) throw new Error(`${key} is not a conversation of ${sourceId}`);
    return key.slice(head.length);
  };
  /* The frame of conversation `key`'s tab once its page is drawn. */
  const frameOf = (page, key) => until(async () => {
    for (const f of page.frames()) {
      try { if (await f.evaluate((k) => !!document.body && document.body.dataset.conversation === k, key)) return f; } catch (_) { /* not that frame */ }
    }
    return null;
  }, 15000, 250);
  /* Brings the conversation's tab to the front and runs `fn` in its page. */
  const read = async (page, handle, key, fn) => {
    await handle.ask('show', { id: idOf(key) });
    const f = await frameOf(page, key);
    if (!f) throw new Error(`the page of ${key} did not show`);
    return f.evaluate(fn);
  };

  const mod = {
    standIn: true,
    extensions: () => [path.join(__dirname, 'stand-in', sourceId)],
    start: async (opts) => {
      const dir = path.join(opts.home, '.agent-plus-peer-test', sourceId);
      fs.mkdirSync(dir, { recursive: true });
      return { dir, ask: control.client(dir) };
    },
    settings: (handle) => ({ [`agentPlusPeerTest.${SETTING[sourceId]}.control`]: handle.dir }),
    stop: async () => {},
    /* The first request waits for the extension to start in the window. */
    open: async (page, handle, title) => `${sourceId}:${await handle.ask('open', { title }, 120000)}`,
    send: async (page, handle, fromKey, toKey, text) => {
      const id = idOf(fromKey);
      const listed = await handle.ask('run', { id, kind: 'list' }, 90000);
      if (listed.outcome !== 'listed') return { outcome: listed.outcome, via: '', reason: listed.reason || '' };
      const row = (listed.conversations || []).find((c) => c.key === toKey);
      if (!row) return { outcome: 'refused', via: '', reason: `the list does not give ${toKey}` };
      if (row.channel === 'agent-plus') {
        const r = await handle.ask('run', { id, kind: 'send', to: toKey, text }, 90000);
        return { outcome: r.outcome, via: 'generic', reason: r.reason || '' };
      }
      if (!row.channel) return { outcome: 'refused', via: '', reason: row.reason || 'no channel reaches it' };
      await handle.ask('note', { id, text: `To reach ${row.title}, the list says: ${row.instruction || '(no sentence)'}` });
      return { outcome: 'native', via: row.channel, instruction: row.instruction || '' };
    },
    lastReceived: (page, handle, key) => read(page, handle, key, () => {
      const all = document.querySelectorAll('.entry.other');
      const e = all[all.length - 1];
      return e ? { text: e.querySelector('.text').textContent, kind: e.dataset.kind, label: e.querySelector('.label').textContent,
        barColor: getComputedStyle(e).borderLeftColor } : null;
    }),
    draft: (page, handle, key) => read(page, handle, key, () => document.getElementById('draft').value),
    setInbound: (handle, key, how) => handle.ask('inbound', Object.assign({ id: idOf(key) }, how || {})),
    /* As the user would: types `text` into the conversation and waits for the turn it starts to end. */
    say: async (page, handle, key, text) => { await handle.ask('say', { id: idOf(key), text }, 30000); },
  };
  if (sourceId === 'claude-code') {
    /* The supervisor may be a conversation of any agent; the stand-in plays the part of Claude Code Plus that takes its
       requests (stand-in/supervising.js). */
    mod.supervise = (page, handle, supervisorKey, key) => handle.ask('supervise', { supervisor: supervisorKey, key });
    mod.supervisesAnyAgent = true;
  } else {
    /* A supervisor's tools: the model calls one in conversation `supKey` and the call resolves to what it answered. */
    const tool = (handle, supKey, name, params) => handle.ask('tool', { id: idOf(supKey), tool: name, params }, 150000);
    Object.assign(mod, {
      manage: (page, handle, supKey, key, op) => {
        if (op === 'take' || op === 'drop') return tool(handle, supKey, 'supervise_manage', { op, key });
        if (op === 'all' || op === 'new') return tool(handle, supKey, 'supervise_manage', { op, value: key });
        throw new Error(`manage: op is take, drop, all or new, not ${JSON.stringify(op)}`);
      },
      relay: (page, handle, supKey, key, text) => tool(handle, supKey, 'supervise_relay', { to: key, text }),
      peek: (page, handle, supKey, key) => tool(handle, supKey, 'supervise_peek', { key }),
      lastNotice: (page, handle, supKey) => read(page, handle, supKey, () => {
        const all = document.querySelectorAll('.entry.notice');
        return all.length ? all[all.length - 1].querySelector('.text').textContent : null;
      }),
    });
  }
  return mod;
}

module.exports = { standIn };
