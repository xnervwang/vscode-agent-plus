// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A waiting row's `awaits` (src/workplan.js): how both forms are read and checked, and how the Work plan view shows
 * them on the row, as a link in its hover and in its dialog's argument, in English and in Chinese, falling back to the
 * title the plan recorded when no source lists the conversation.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');

const C = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const X = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';

module.exports = async ({ eq, tmp, root }) => {
  const plan = require(path.join(root, 'src', 'workplan.js'));
  const of = (awaits, state = 'waiting', waitingOn) => plan.awaitsOf({ awaits }, state, waitingOn);

  /* ── Reading ── */
  eq([of({ session: C, title: '  Port   the importer ' }, 'waiting', 'session'), of({ session: `codex:${X}`, title: 'x' }, 'waiting', 'session'),
    of({ row: '2.1' }, 'waiting', 'other')],
  [{ kind: 'session', key: C, sourceId: 'claude-code', sessionId: C, title: 'Port the importer' },
    { kind: 'session', key: `codex:${X}`, sourceId: 'codex', sessionId: X, title: 'x' }, { kind: 'row', row: '2.1' }],
  'a waiting row reads the conversation it waits for, by a Claude Code session id or <source id>:<session id>, and the row by its number');
  eq([of({ session: C }, 'waiting', 'other'), of({ row: '2' }, 'waiting', 'session'), of({ row: '2' }, 'doing', 'other'),
    of({ row: '2' }, 'discussing', 'other'), of({ session: C, row: '2' }, 'waiting', 'session')],
  [null, null, null, null, null], 'a form whose waitingOn does not go with it, or a row in another state, waits for nothing');
  eq([of({ session: 'ses_df3c28ab2ffe0TYFbXAnoBpqy6' }, 'waiting', 'session'), of({ session: `claude-code:${C}` }, 'waiting', 'session'),
    of({ session: C.toUpperCase() }, 'waiting', 'session'), of({ session: 'Codex:abc' }, 'waiting', 'session'),
    of({ row: '0' }, 'waiting', 'other'), of({ row: '1.0' }, 'waiting', 'other'), of({ row: '1.2.3.4.5.6.7.8.9' }, 'waiting', 'other'),
    of({ row: 3 }, 'waiting', 'other'), of('3', 'waiting', 'other'), of(['3'], 'waiting', 'other')],
  [null, null, null, null, null, null, null, null, null, null],
  'a malformed key or number reads as no target: an OpenCode id without its source, a misspelt source, a capitalised id, row 0, a number nine levels deep');
  eq(of({ session: C, title: 'y'.repeat(201) }, 'waiting', 'session').title, '', 'a title over 200 characters reads as none, and the key stays');
  eq(of({ session: C, title: '\u{1F600}'.repeat(200) }, 'waiting', 'session').title, '\u{1F600}'.repeat(200), 'the limit counts code points as plan-row.py does, so a title of 200 emoji is kept');

  const dir = tmp('awaits-plans');
  const file = path.join(dir, 'p.json');
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
  fs.writeFileSync(file, JSON.stringify({ nodes: [
    { title: 'Build it', state: 'done' },
    { title: 'Publish', state: 'todo', children: [{ title: 'Wait for the build', state: 'waiting', waitingOn: 'other', awaits: { row: '1' }, since: iso(now - 3 * 3600e3) }] },
    { title: 'Wait for the review', state: 'waiting', waitingOn: 'session', awaits: { session: `codex:${X}`, title: 'Review the parser' }, since: iso(now - 3 * 3600e3) },
    { title: 'Wait for the gone one', state: 'waiting', waitingOn: 'session', awaits: { session: C, title: 'Old title' }, since: iso(now - 3 * 3600e3) },
    { title: 'Wait for nobody known', state: 'waiting', waitingOn: 'session', since: iso(now - 3 * 3600e3) },
    { title: 'Wait for a row not there', state: 'waiting', waitingOn: 'other', awaits: { row: '9' }, since: iso(now - 3 * 3600e3) },
  ] }));
  const p = plan.readPlanAt(file, 'plan');
  eq([p.nodes[1].children[0].awaits, p.nodes[2].awaits.title, p.nodes[4].awaits, plan.rowAt(p.nodes, '2.1').title, plan.rowAt(p.nodes, '7')],
    [{ kind: 'row', row: '1' }, 'Review the parser', null, 'Wait for the build', null], 'readPlanAt() keeps them on the rows, and rowAt() finds a row by its number');

  /* ── The Work plan view ── */
  const { vscode } = fake.create();
  const undo = fake.install(vscode);
  fake.fresh(root);
  const text = require(path.join(root, 'src', 'conversations-text.js'));
  const views = require(path.join(root, 'src', 'workplan-view.js'));
  let lang = 'en';
  const tree = new views.WorkPlanProvider({ read: () => p, text: () => text.textFor(lang),
    waitedFor: (sourceId, sessionId) => (sourceId === 'codex' && sessionId === X ? { title: 'Review the parser now', doing: ['Read the diff', 'Run the tests'] } : null) });
  tree.setScoped(true);
  tree.setFocus('plan', 'codex');
  tree.refresh();
  const el = (num) => tree.elementAt(num);
  const item = (num) => tree.getTreeItem(el(num));
  const linkOf = (tip) => {
    const m = /\]\(command:([\w.]+)\?([^)]+)\)/.exec(tip.value || '');
    return m ? [m[1], JSON.parse(decodeURIComponent(m[2]))] : null;
  };
  eq([item('3').description, item('4').description, item('2.1').description, item('6').description, item('5').description],
    ['waiting for "Review the parser now" · 3h', 'waiting for "Old title" · 3h', 'waiting for row 1 "Build it" (done) · 3h',
      'waiting for row 9 (no such row) · 3h', 'for 3h'],
  'a row names its target before the time in its state: a conversation by its current or recorded title, a row by its number, title and state; a row without one shows only the time');
  const t3 = item('3').tooltip, t4 = item('4').tooltip, t21 = item('2.1').tooltip;
  eq([linkOf(t3), linkOf(t4), linkOf(t21), t3.isTrusted, item('5').tooltip.isTrusted],
    [['agentPlus.openConversation', [{ sourceId: 'codex', sessionId: X, title: 'Review the parser now' }]],
      ['agentPlus.openConversation', [{ sourceId: 'claude-code', sessionId: C, title: 'Old title' }]],
      ['agentPlus.showWorkPlanOf', [{ sourceId: 'codex', sessionId: 'plan', row: '1' }]],
      { enabledCommands: ['agentPlus.openConversation', 'agentPlus.showWorkPlanOf'] }, undefined],
  'the hover links to that conversation, or to that row of this plan, and trusts only those two commands');
  eq([/It is doing: Read the diff; Run the tests/.test(t3.value), /Not listed now/.test(t3.value), /Not listed now/.test(t4.value), /It is doing/.test(t4.value)],
    [true, false, true, false], 'the hover adds what that conversation is doing, or says no source lists it now and the title is the recorded one');
  const v3 = t3.value, at3 = (x) => v3.indexOf(x);
  eq([at3('waiting on another conversation') < at3('](command:'), at3('](command:') < at3('It is doing')], [true, true],
    'the link comes right after the line saying who the row waits on, and what that conversation is doing comes after the link');
  const d3 = item('3').command.arguments[0], d21 = item('2.1').command.arguments[0];
  eq([item('3').command.command, d3.awaits, d21.awaits, d21.num, tree.detailOf(el('5')).awaits],
    ['agentPlus.showWorkPlanDetail',
      { kind: 'session', sourceId: 'codex', sessionId: X, title: 'Review the parser now', words: 'waiting for "Review the parser now"', doing: ['Read the diff', 'Run the tests'], gone: false },
      { kind: 'row', row: '1', words: 'waiting for row 1 "Build it" (done)', sourceId: 'codex', sessionId: 'plan' }, '2.1', null],
  'a click opens the row\'s dialog, whose argument carries the target for the dialog\'s button');

  lang = 'zh-cn';
  tree.refresh();
  eq([item('3').description, item('2.1').description, item('6').description, tree.detailOf(el('4')).awaits.words],
    ['在等「Review the parser now」 · 3h', '在等第 1 行「Build it」（已完成） · 3h', '在等第 9 行（没有这一行） · 3h', '在等「Old title」'],
    'in a Chinese editor the words are Chinese');
  eq(/它在做：Read the diff；Run the tests/.test(item('3').tooltip.value), true, 'and so is the hover');
  lang = 'en';
  tree.refresh();

  const long = 'L'.repeat(60);
  const p2 = JSON.parse(JSON.stringify(p));
  p2.nodes[3].awaits.title = long;
  const t2 = new views.WorkPlanProvider({ read: () => p2 });
  t2.setFocus('plan', 'codex');
  t2.refresh();
  eq(t2.getTreeItem(t2.elementAt('4')).description, `waiting for "${'L'.repeat(39)}…" · 3h`, 'a long title is cut to 40 characters on the row');

  /* ── Finding a row by its number, for TreeView.reveal() ── */
  const a = el('2.1');
  eq([tree.getTreeItem(a).label, tree.getParent(a) && tree.getParent(a).num, tree.getParent(el('2')), el('9'), el('2.5'), el('x')],
    ['2.1. Wait for the build', '2', undefined, null, null, null],
    'elementAt() gives the element getChildren() gives for a row, and getParent() the row above it');
  eq(a.key, tree.getChildren(tree.getChildren().find((e) => e.num === '2'))[0].key, 'with the same id, so the view finds it');
  undo();
};
