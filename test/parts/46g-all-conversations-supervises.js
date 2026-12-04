// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * `supervises` on allConversations() entries (src/views.js, src/host.js): an entry carries `supervises: true` when its
 * source lists 'supervise' in its features, for the machine-wide list and this window's alike, and has no such field
 * otherwise; the entries stay frozen, and the core lists the feature.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const sources = require(path.join(root, 'src', 'sources.js'));
  eq(['supervise', 'confirmRequest'].map((f) => sources.FEATURES.includes(f)), [true, true], 'the core\'s FEATURES list \'supervise\' and \'confirmRequest\'');

  const viewOptions = { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20, attentionWarmupMs: 0, attentionBatchMs: 10 };
  const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await wait(20); };
  const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.notifications.enabled': false } });
  eq(['supervise', 'confirmRequest'].map((f) => b.api.features.includes(f)), [true, true], 'and so does the interface');

  const X1 = '0199aaaa-1111-7222-8333-444455556666', X2 = '0199bbbb-1111-7222-8333-444455556666';
  const C1 = 'cccccccc-0000-4000-8000-000000000001', O1 = 'ses_0123456789abcdefABCDEF', T1 = 't-1';
  const codexChanged = new fake.EventEmitter();
  const conv = (sessionId, title, lastActiveAt) => ({ sessionId, title, cwd: '/w', lastActiveAt, running: true, state: 'idle' });
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['messages', 'supervise'], onDidChangeConversations: codexChanged.event,
    listConversations: async () => [conv(X1, 'Supervise the release', 4000)],
    listAllConversations: async () => [conv(X1, 'Supervise the release', 4000), conv(X2, 'In another window', 3000)] });
  b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', listConversations: async () => [conv(C1, 'No features', 2000)] });
  const opencode = (features) => b.api.registerSource({ protocol: 1, id: 'opencode-plus', label: 'OpenCode', features,
    listConversations: async () => [conv(O1, 'Other features', 1000)] }).registration;
  const first = opencode(['messages', 'stewards']);
  b.api.registerSource(Object.defineProperty({ protocol: 1, id: 'throws', label: 'Throws', listConversations: async () => [conv(T1, 'Features throw', 500)] },
    'features', { get() { throw new Error('no features'); } }));

  const storeDir = path.join(b.home, 'session-list');
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(path.join(storeDir, '0123456789abcdef.json'),
    JSON.stringify({ format: 1, label: '', groups: {}, s: { [JSON.stringify(['codex', X1])]: { c: ['green', 100] } }, imported: {}, sweepAt: 0 }));

  const told = [];
  const sub = b.api.onDidChangeAllConversations(() => told.push(b.api.allConversations().length));
  await until(() => told.length);
  const list = b.api.allConversations();
  const has = (c) => Object.prototype.hasOwnProperty.call(c, 'supervises');
  eq(list.map((c) => [c.sourceId, c.sessionId, has(c) ? c.supervises : 'none']),
    [['codex', X1, true], ['codex', X2, true], ['claude-code', C1, 'none'], ['opencode-plus', O1, 'none'], ['throws', T1, 'none']],
    'each conversation of a source that lists \'supervise\' has supervises: true, from its machine-wide list and this window\'s; the others, '
      + 'a source with no features, one with other features and one whose features throw, have no supervises field');
  const x1 = list.find((c) => c.sessionId === X1);
  eq([Object.keys(x1), x1.color], [['sourceId', 'label', 'sessionId', 'title', 'steward', 'cwd', 'lastActiveAt', 'color', 'supervises'], 'green'],
    'supervises comes after the other fields, beside a colour when the conversation has one');
  eq([Object.isFrozen(list), list.every((c) => Object.isFrozen(c))], [true, true], 'the list and every entry in it are frozen');
  let changed = false;
  try { x1.supervises = false; changed = x1.supervises === false; } catch (_) { changed = false; }
  eq(changed, false, 'and supervises cannot be changed on an entry');

  codexChanged.fire();
  await wait(250);
  eq([told.length, b.api.allConversations().filter((c) => c.supervises === true).length], [1, 2],
    'a pass where nothing changed fires no change, and the entries still carry supervises');

  first.dispose();
  opencode(['messages', 'supervise']);
  await until(() => told.length > 1 && b.api.allConversations().some((c) => c.sessionId === O1 && c.supervises === true));
  eq([told.length > 1, b.api.allConversations().filter((c) => c.supervises === true).map((c) => c.sessionId)], [true, [X1, X2, O1]],
    'a source registered again with \'supervise\' added gives its conversations supervises: true, and listeners are told of the change');
  sub.dispose();
  b.close();
};
