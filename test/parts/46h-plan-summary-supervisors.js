// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisors in planSummary() (src/views.js, src/supervisor-label.js): the lead and observers from stewardsOf(),
 * the conversations a supervisor leads and observes in its own summary, from a source's managedBy() or else from the
 * last list pass, and onDidChangePlanSummary firing when any of them changes.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const C = 'dddddddd-0000-4000-8000-000000000004', E = 'eeeeeeee-0000-4000-8000-000000000005';
const SUP = 'aaaaaaaa-0000-4000-8000-000000000001', OBS = 'bbbbbbbb-0000-4000-8000-000000000002';

module.exports = async ({ eq, tmp, root, wait }) => {
  const { summaryPart, managedFromPass } = require(path.join(root, 'src', 'supervisor-label.js'));
  const lead = { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false, lead: true };
  const obs = { sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false, lead: false };
  const self = { sourceId: 'claude-code', sessionId: C };
  const far = { sourceId: 'codex', sessionId: 'far', title: 'Far away', open: true };
  eq([summaryPart([lead, obs], null, self), summaryPart([], null, self), summaryPart([], { leads: [far], observes: [] }, self), summaryPart([obs], null, self).lead],
    [{ lead: { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false },
      observers: [{ sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false }], leading: [], observing: [], manages: 0, self },
    null, { lead: null, observers: [], leading: [far], observing: [], manages: 1, self }, null],
    'summaryPart() is null when every list is empty; otherwise it leaves out the lead mark and counts what the conversation manages');
  eq([...managedFromPass([['a', '1', ' One '], ['a', '2', 'Two'], ['a', '3', 'Three']], (s, id) => (id === '3' ? [] : id === '1' ? [lead, obs] : [lead]),
    (s, id) => s + '/' + id)],
  [['claude-code/' + SUP, { leads: [{ sourceId: 'a', sessionId: '1', title: 'One' }, { sourceId: 'a', sessionId: '2', title: 'Two' }], observes: [] }],
    ['claude-code/' + OBS, { leads: [], observes: [{ sourceId: 'a', sessionId: '1', title: 'One' }] }]],
  'managedFromPass() gives each supervisor the conversations of the pass that name it, as leads or observes, with their titles trimmed');

  const viewOptions = { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, debounceMs: 20, attentionMs: 1e9, attentionWarmupMs: 0, attentionBatchMs: 10 };
  const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await wait(20); };
  const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.notifications.enabled': false } });
  const ws = tmp('ws');
  b.vscode.workspace.workspaceFolders = [{ uri: b.vscode.Uri.file(ws) }];
  const dir = tmp('plans');
  const write = (id, nodes) => fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ nodes }));
  write(C, [{ title: 'Export', state: 'doing' }]);
  write(SUP, [{ title: 'Watch the others', state: 'doing' }]);
  write(E, [{ title: 'Import', state: 'todo' }]);
  const titles = { [C]: 'Export', [E]: 'Import', [SUP]: 'The supervisor', [OBS]: 'Night watch' };
  let named = { [C]: [lead, obs], [E]: [lead] };
  const heard = new Set();
  b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', features: ['stewardList'],
    planPath: (id) => path.join(dir, id + '.json'), planDir: () => dir,
    listConversations: async () => [C, E, SUP, OBS].map((id) => ({ sessionId: id, title: titles[id], cwd: ws, state: 'idle',
      running: true, steward: id === SUP || id === OBS })),
    stewardsOf: (sourceId, sessionId) => (sourceId === 'claude-code' && named[sessionId]) || [],
    onDidChangeStewards: (fn) => { heard.add(fn); return { dispose: () => heard.delete(fn) }; } });
  await wait(120);

  const told = [];
  const sub = b.api.onDidChangePlanSummary((e) => told.push(e.sessionId));
  const watched = b.api.planSummary('claude-code', C);
  eq([watched.supervisors, Object.isFrozen(watched.supervisors), Object.isFrozen(watched.supervisors.observers[0]), Object.isFrozen(watched.supervisors.self)],
    [{ lead: { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false },
      observers: [{ sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false }], leading: [], observing: [], manages: 0,
      self: { sourceId: 'claude-code', sessionId: C } }, true, true, true],
    'a supervised conversation\'s summary names its lead and its observers and its own ids, frozen like the rest');
  b.api.planSummary('claude-code', SUP);
  b.control.state.handlers['agentPlus.refreshWorkPlan']();
  await until(() => told.includes(SUP));
  const mine = b.api.planSummary('claude-code', SUP).supervisors;
  eq([mine, Object.isFrozen(mine.leading), Object.isFrozen(mine.leading[0])],
    [{ lead: null, observers: [], leading: [{ sourceId: 'claude-code', sessionId: C, title: 'Export', open: false }, { sourceId: 'claude-code', sessionId: E, title: 'Import', open: false }],
      observing: [], manages: 2, self: { sourceId: 'claude-code', sessionId: SUP } }, true, true],
    'with no source giving a supervisor\'s list, its list is the conversations of the last list pass that name it as lead, and the change event fires for it');
  eq(b.api.planSummary('claude-code', E).supervisors.observers, [], 'one with only a lead has an empty observers list');

  told.length = 0;
  named = { [C]: [obs], [E]: [lead] };
  for (const fn of [...heard]) fn();
  await until(() => told.includes(C) && told.includes(SUP));
  eq([b.api.planSummary('claude-code', C).supervisors.lead, b.api.planSummary('claude-code', SUP).supervisors.leading.map((c) => c.title)], [null, ['Import']],
    'when the source reports a change, a conversation the lead stopped leading shows no lead, the supervisor\'s list drops it, and both fire');
  named = { [C]: [], [E]: [] };
  told.length = 0;
  for (const fn of [...heard]) fn();
  await until(() => told.includes(C) && told.includes(SUP));
  eq([b.api.planSummary('claude-code', C).supervisors, b.api.planSummary('claude-code', SUP).supervisors], [undefined, undefined],
    'once nobody supervises either conversation, neither summary has the field');
  eq(b.api.planSummary('claude-code', OBS), null, 'a conversation without a plan has no summary and no supervisors');
  sub.dispose();
  b.close();

  /* A source with 'stewardManaged' gives a supervisor's list, closed and unlisted conversations included. This
     process's window entry in the plan folder (src/session-windows.js) shows "far". */
  fs.mkdirSync(path.join(dir, 'windows'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'windows', `${process.pid}.json`), JSON.stringify({ at: Date.now(), name: 'w', sessions: ['far'] }));
  const c = boot(root, tmp, { viewOptions, config: { 'agentPlus.notifications.enabled': false } });
  c.vscode.workspace.workspaceFolders = [{ uri: c.vscode.Uri.file(ws) }];
  let answer = { leads: [{ sourceId: 'codex', sessionId: 'far', title: '  Far away  ' }], observes: [{ sourceId: 'codex', sessionId: 'gone', title: '' }] };
  let third = null;
  const told2 = [], heard2 = new Set();
  const asked = { claude: 0, codex: 0, third: 0 };
  c.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', features: ['stewardManaged'],
    planPath: (id) => path.join(dir, id + '.json'), planDir: () => dir,
    listConversations: async () => [{ sessionId: SUP, title: 'The supervisor', cwd: ws, state: 'idle', running: true, steward: true }],
    managedBy: (sourceId, sessionId) => { asked.claude++; if (sessionId !== SUP) return null; return typeof answer === 'function' ? answer() : answer; },
    onDidChangeStewards: (fn) => { heard2.add(fn); return { dispose: () => heard2.delete(fn) }; } });
  c.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['stewardList'],
    planPath: (id) => path.join(dir, 'codex-' + id + '.json'), planDir: () => dir,
    listConversations: async () => [{ sessionId: C, title: 'Export', cwd: ws, state: 'idle', running: true }],
    stewardsOf: (sourceId, sessionId) => (sourceId === 'codex' && sessionId === C ? [lead] : []),
    managedBy: () => { asked.codex++; return { leads: [{ sourceId: 'codex', sessionId: 'never', title: 'Never' }], observes: [] }; } });
  c.api.registerSource({ protocol: 1, id: 'third', label: 'Third', features: ['stewardManaged'],
    listConversations: async () => [],
    managedBy: () => { asked.third++; return third; } });
  await wait(120);
  const sub2 = c.api.onDidChangePlanSummary((e) => told2.push(e.sessionId));
  const sup = () => c.api.planSummary('claude-code', SUP).supervisors;
  const first = sup();
  eq([first, Object.isFrozen(first.observing[0]), asked.third, asked.codex],
    [{ lead: null, observers: [], leading: [{ sourceId: 'codex', sessionId: 'far', title: 'Far away', open: true }],
      observing: [{ sourceId: 'codex', sessionId: 'gone', title: '', open: false }], manages: 2, self: { sourceId: 'claude-code', sessionId: SUP } }, true, 0, 0],
    'a supervisor\'s list is what the first source with \'stewardManaged\' gives, before any list pass, its titles trimmed and `open` '
      + 'from the window entries; no other source is asked: not a later one, and not one with managedBy() but without the feature');

  answer = { leads: [], observes: [{ sourceId: 'codex', sessionId: 'far', title: 'Far away' }] };
  for (const fn of [...heard2]) fn();
  await until(() => told2.includes(SUP));
  eq([sup().leading, sup().observing.map((x) => x.sessionId), sup().manages], [[], ['far'], 1],
    'a source that lists only \'stewardManaged\' is listened to: when it reports a change the list follows and the event fires');

  answer = 'not an object';
  third = { leads: [{ sourceId: 'codex', sessionId: 'c3', title: 'From the third' }] };
  for (const fn of [...heard2]) fn();
  await until(() => sup() && sup().leading.length);
  eq([sup().leading.map((x) => x.title), sup().observing], [['From the third'], []],
    'when the first source answers with something other than an object, the next one\'s answer is used, and one without `observes` gives an empty observing list');

  answer = () => { throw new Error('x'); };
  third = [{ leads: [] }];
  c.control.state.handlers['agentPlus.refreshWorkPlan']();
  await until(() => sup() && sup().leading.length && sup().leading[0].sessionId === C);
  eq(sup().leading, [{ sourceId: 'codex', sessionId: C, title: 'Export', open: false }],
    'with a source that throws and one that answers an array, the list comes from the last list pass');

  const long = 'x'.repeat(300);
  answer = { leads: [null, 5, { sourceId: '', sessionId: 'x' }, { sourceId: 'codex', sessionId: ' pad' }, { sourceId: 'codex', sessionId: 'ok', title: long },
    { sourceId: 'codex', sessionId: 'ok', title: 'again' }], observes: 'not an array' };
  for (const fn of [...heard2]) fn();
  await until(() => sup() && sup().leading.length && sup().leading[0].sessionId === 'ok');
  eq([sup().leading.map((x) => [x.sessionId, x.title.length]), sup().observing], [[['ok', 200]], []],
    'a source\'s answer is cleaned: entries without two usable ids and repeats are dropped, titles cut to 200 characters, and an `observes` that is not an array is empty');

  const many = (p, n) => Array.from({ length: n }, (_, i) => ({ sourceId: 'codex', sessionId: p + i, title: p + i }));
  answer = { leads: many('l', 150), observes: [{ sourceId: 'codex', sessionId: 'l0', title: 'twice' }].concat(many('o', 120)) };
  for (const fn of [...heard2]) fn();
  await until(() => sup() && sup().leading.length === 100);
  eq([sup().leading.length, sup().observing.length, sup().observing[0].sessionId, sup().manages], [100, 99, 'o0', 199],
    'each array is read up to 100 entries, and a conversation among the leads is not observed as well');

  told2.length = 0;
  answer = { leads: [], observes: [] };
  for (const fn of [...heard2]) fn();
  await until(() => told2.includes(SUP));
  eq(sup(), undefined, 'an empty answer leaves the supervisor nothing to manage, without falling back to the list pass');
  sub2.dispose();
  c.close();
};
