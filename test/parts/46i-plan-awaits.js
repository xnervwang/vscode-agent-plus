// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A row that waits for another conversation or another row of its plan, in the running core (src/views.js): the button
 * its dialog gets and what a click on it runs, agentPlus.showWorkPlanOf with a row, which shows that row in the Work plan
 * view, and the plan summary's `awaits` on the rows a plan bar lists.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const S = 'aaaaaaaa-0000-4000-8000-00000000000a', N = 'bbbbbbbb-0000-4000-8000-00000000000b';
const C = 'cccccccc-0000-4000-8000-00000000000c', G = 'dddddddd-0000-4000-8000-00000000000d';

module.exports = async ({ eq, tmp, root, wait }) => {
  const viewOptions = { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, debounceMs: 20 };
  const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.notifications.enabled': false } });
  const ws = tmp('ws'), dir = tmp('plans'), ccDir = tmp('cc-plans');
  b.vscode.workspace.workspaceFolders = [{ uri: b.vscode.Uri.file(ws) }];
  fs.writeFileSync(path.join(dir, S + '.json'), JSON.stringify({ nodes: [
    { title: 'Build it', state: 'done' },
    { title: 'Publish', state: 'todo', children: [{ title: 'Wait for the build', state: 'waiting', waitingOn: 'other', awaits: { row: '1' } }] },
    { title: 'Wait for the review', state: 'waiting', waitingOn: 'session', awaits: { session: C, title: 'Old title' } },
    { title: 'Wait for the gone one', state: 'waiting', waitingOn: 'session', awaits: { session: G, title: 'Gone one' } },
    { title: 'Plain wait', state: 'waiting', waitingOn: 'build' },
  ] }));
  fs.writeFileSync(path.join(dir, N + '.json'), JSON.stringify({ nodes: [{ title: 'Other work', state: 'doing' }] }));
  fs.writeFileSync(path.join(ccDir, C + '.json'), JSON.stringify({ nodes: [{ title: 'Read the diff', state: 'doing' }, { title: 'Later', state: 'todo' }] }));
  const opened = [];
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(dir, id + '.json'), planDir: () => dir,
    listConversations: async () => [{ sessionId: S, title: 'Ship the release', cwd: ws, state: 'idle', running: true },
      { sessionId: N, title: 'Something else', cwd: ws, state: 'idle', running: true }],
    open: async (id, row) => { opened.push(['codex', id, row.title]); return 'tab'; } });
  b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', planPath: (id) => path.join(ccDir, id + '.json'), planDir: () => ccDir,
    listConversations: async () => [{ sessionId: C, title: 'Review the parser', cwd: ws, state: 'working', running: true }],
    open: async (id, row) => { opened.push(['claude-code', id, row.title]); return 'tab'; } });
  await wait(150);
  const view = b.control.state.views['agentPlus.workPlan'];
  const h = b.control.state.handlers;
  await h['agentPlus.showWorkPlanOf']({ sourceId: 'codex', sessionId: S });
  await wait(40);
  const tree = view.provider;
  const detail = (num) => tree.getTreeItem(tree.elementAt(num)).command.arguments[0];
  let pick = () => undefined;
  b.control.answer('', (message, buttons) => pick(message, buttons));
  const dialogs = () => b.control.state.said.map((m) => [m.message, m.buttons]);

  /* ── The dialog's button ── */
  eq([tree.getTreeItem(tree.elementAt('3')).description, tree.getTreeItem(tree.elementAt('4')).description],
    ['waiting for "Review the parser"', 'waiting for "Gone one"'],
    'the row names the conversation by the title its source lists it under, or by the recorded one when no source lists it');
  b.control.state.said.length = 0;
  pick = (m, buttons) => buttons[0];
  await h['agentPlus.showWorkPlanDetail'](detail('3'));
  eq([dialogs(), opened.splice(0)], [[['Wait for the review', ['Open "Review the parser"']]], [['claude-code', C, 'Review the parser']]],
    'a row waiting for a conversation has an Open "<title>" button, and a click on it opens that conversation through its source');
  b.control.state.said.length = 0;
  const before = b.control.state.commands.length;
  pick = (m, buttons) => (m === 'Wait for the build' ? buttons[0] : undefined);
  await h['agentPlus.showWorkPlanDetail'](detail('2.1'));
  const ran = b.control.state.commands.slice(before).map((c) => c[0]);
  const shown = view.revealed[view.revealed.length - 1];
  eq([dialogs(), ran.includes('agentPlus.workPlan.focus'), shown && shown[0].num, shown && shown[1]],
    [[['Wait for the build', ['Open row 1']], ['Build it', []]], true, '1', { select: true, focus: true, expand: true }],
    'a row waiting for another row has an Open row N button, which selects that row in the Work plan view and opens its dialog in place of this one');
  b.control.state.said.length = 0;
  pick = () => undefined;
  const shownBefore = view.revealed.length;
  await h['agentPlus.showWorkPlanDetail'](detail('3'));
  await h['agentPlus.showWorkPlanDetail'](detail('5'));
  eq([dialogs(), opened.length, view.revealed.length - shownBefore], [[['Wait for the review', ['Open "Review the parser"']], ['Plain wait', []]], 0, 0],
    'a dialog closed without the button opens nothing, and a row that names no target has no button');
  b.vscode.env.language = 'zh-cn';
  b.control.state.said.length = 0;
  await h['agentPlus.showWorkPlanDetail'](detail('3'));
  await h['agentPlus.showWorkPlanDetail'](detail('2.1'));
  eq(dialogs().map((d) => d[1][0]), ['打开「Review the parser」', '打开第 1 行'], 'in a Chinese editor the buttons are Chinese');
  b.vscode.env.language = 'en';

  /* ── agentPlus.showWorkPlanOf with a row ── */
  await h['agentPlus.showWorkPlanOf']({ sourceId: 'codex', sessionId: N });
  await wait(40);
  const n = view.revealed.length;
  await h['agentPlus.showWorkPlanOf']({ sourceId: 'codex', sessionId: S, row: '2.1' });
  const got = view.revealed[view.revealed.length - 1];
  eq([view.revealed.length - n, got && got[0].num, got && tree.getTreeItem(got[0]).label, tree.focus],
    [1, '2.1', '2.1. Wait for the build', S], 'with a row, agentPlus.showWorkPlanOf moves the view to that plan at once and selects the row there');
  await h['agentPlus.showWorkPlanOf']({ sourceId: 'codex', sessionId: S, row: '9' });
  await h['agentPlus.showWorkPlanOf']({ sourceId: 'codex', sessionId: S });
  eq(view.revealed.length - n, 1, 'a number the plan does not have, or none, selects nothing');

  /* ── The plan summary ── */
  const s = b.api.planSummary('codex', S);
  const aims = s && s.open.filter((r) => r.awaits).map((r) => [r.number, r.awaits]);
  eq(aims, [
    ['2.1', { kind: 'row', number: '1', title: 'Build it', state: 'done' }],
    ['3', { kind: 'session', sourceId: 'claude-code', sessionId: C, title: 'Review the parser', doing: 'Read the diff' }],
    ['4', { kind: 'session', sourceId: 'claude-code', sessionId: G, title: 'Gone one', doing: '' }],
  ], 'the summary\'s open rows carry what they wait for: the row with its title and state, the conversation with its title now, or the recorded one, and its doing row');
  b.close();
};
