// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisors in planSummary() (src/views.js, src/supervisor-label.js): the lead and the observers stewardsOf()
 * names, how many conversations a supervisor's own conversation manages, and onDidChangePlanSummary when they change.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const C = 'dddddddd-0000-4000-8000-000000000004', E = 'eeeeeeee-0000-4000-8000-000000000005';
const SUP = 'aaaaaaaa-0000-4000-8000-000000000001', OBS = 'bbbbbbbb-0000-4000-8000-000000000002';

module.exports = async ({ eq, tmp, root, wait }) => {
  const { summaryPart, countManaged } = require(path.join(root, 'src', 'supervisor-label.js'));
  const lead = { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false, lead: true };
  const obs = { sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false, lead: false };
  eq([summaryPart([lead, obs], 0), summaryPart([], 0), summaryPart([], 2), summaryPart([obs], 0).lead],
    [{ lead: { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false },
      observers: [{ sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false }], manages: 0 },
    null, { lead: null, observers: [], manages: 2 }, null],
    'the part of a summary: the lead and the observers without their lead mark, and nothing at all for a conversation that has no supervisor and manages none');
  eq([...countManaged([['a', '1'], ['a', '2'], ['a', '3']], (s, id) => (id === '3' ? [] : id === '1' ? [lead, obs] : [lead]), (s, id) => s + '/' + id)],
    [['claude-code/' + SUP, 2], ['claude-code/' + OBS, 1]], 'each supervisor is counted once for every conversation that names it');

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
  let named = { [C]: [lead, obs], [E]: [lead] };
  const heard = new Set();
  b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', features: ['stewardList'],
    planPath: (id) => path.join(dir, id + '.json'), planDir: () => dir,
    listConversations: async () => [C, E, SUP, OBS].map((id) => ({ sessionId: id, title: id === SUP ? 'The supervisor' : id, cwd: ws, state: 'idle',
      running: true, steward: id === SUP || id === OBS })),
    stewardsOf: (sourceId, sessionId) => (sourceId === 'claude-code' && named[sessionId]) || [],
    onDidChangeStewards: (fn) => { heard.add(fn); return { dispose: () => heard.delete(fn) }; } });
  await wait(120);

  const told = [];
  const sub = b.api.onDidChangePlanSummary((e) => told.push(e.sessionId));
  const watched = b.api.planSummary('claude-code', C);
  eq([watched.supervisors, Object.isFrozen(watched.supervisors), Object.isFrozen(watched.supervisors.observers[0])],
    [{ lead: { sourceId: 'claude-code', sessionId: SUP, title: 'The supervisor', open: false },
      observers: [{ sourceId: 'claude-code', sessionId: OBS, title: 'Night watch', open: false }], manages: 0 }, true, true],
    'a supervised conversation\'s summary names its lead and its observers, frozen like the rest');
  b.api.planSummary('claude-code', SUP);
  b.control.state.handlers['agentPlus.refreshWorkPlan']();
  await until(() => told.includes(SUP));
  eq(b.api.planSummary('claude-code', SUP).supervisors, { lead: null, observers: [], manages: 2 },
    'after a pass over the lists, a supervisor\'s own summary says how many conversations name it, and the change fires for it');
  eq(b.api.planSummary('claude-code', E).supervisors.observers, [], 'one with only a lead has no observers');

  told.length = 0;
  named = { [C]: [], [E]: [lead] };
  for (const fn of [...heard]) fn();
  await until(() => told.includes(C) && told.includes(SUP));
  eq([b.api.planSummary('claude-code', C).supervisors, b.api.planSummary('claude-code', SUP).supervisors.manages], [undefined, 1],
    'when the source says its supervisors changed, a conversation no longer looked after loses the field, the supervisor\'s count drops, and both fire');
  eq(b.api.planSummary('claude-code', OBS), null, 'a conversation without a plan has no summary, so no supervisors either');
  sub.dispose();
  b.close();
};
