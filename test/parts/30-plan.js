// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Reading a plan and drawing it: unknown states are shown by name, marked as not known here, and counted nowhere; a
 * plan in a newer format says so; a source's notice sits above its plan. Adapted from "plan rows in unknown states" in
 * vscode-claude-code-extras' test/check.js.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');

module.exports = async ({ ok, bad, eq, tmp, root }) => {
  const plan = require(path.join(root, 'src', 'workplan.js'));
  const conv = require(path.join(root, 'src', 'conversations.js'));
  const folders = require(path.join(root, 'src', 'folders.js'));
  const dir = tmp('plans');
  const file = path.join(dir, 'p.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'here', nodes: [
    { title: 'known', state: 'todo' },
    { title: 'newer', state: 'blocked', waitingOn: 'user', question: 'Is this asked?' },
    { title: 'no state' },
    { title: 'parent', state: 'doing', children: [{ title: 'odd child', state: 'snoozed' }] },
  ] }));
  const p = plan.readPlanAt(file, 'abc12345');
  const states = p && p.nodes.map((n) => n.state).concat(p.nodes[3].children.map((n) => n.state));
  eq([p.file, p.session, p.title, states, p.format, p.newer], [file, 'abc12345', 'here', ['todo', 'blocked', 'todo', 'doing', 'snoozed'], 1, false],
    'readPlanAt() reads the given path and keeps unknown states');
  eq([plan.readPlanAt(path.join(dir, 'missing.json'), 'abc12345'), plan.readPlanAt(file, '')], [null, null], 'no file or no session reads as no plan');
  eq(p.nodes.map((n) => n.known).concat(p.nodes[3].children.map((n) => n.known)), [true, false, true, true, false], 'each row says whether its state is known');
  const counts = plan.countOpen(p.nodes);
  if (counts.todo === 2 && counts.doing === 1 && !('blocked' in counts) && conv.openCount(p.nodes) === 3 && plan.countUnknown(p.nodes) === 2
    && !folders.planQuestions(p.nodes).length) {
    ok('rows in unknown states are counted by countUnknown() and nowhere else');
  } else bad(`counts ${JSON.stringify(counts)}`);
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{"nodes": [');
  const b = plan.readPlanAt(broken, 's');
  eq([!!b.error, b.nodes.length], [true, 0], 'a file that does not parse comes back with its error');
  const newer = path.join(dir, 'newer.json');
  fs.writeFileSync(newer, JSON.stringify({ format: 3, nodes: [{ title: 'x', state: 'todo' }] }));
  const n = plan.readPlanAt(newer, 's');
  eq([n.format, n.newer, n.nodes.length], [3, true, 1], 'a plan in a newer format is read as far as this format goes, and marked');
  const big = path.join(dir, 'big.json');
  fs.writeFileSync(big, JSON.stringify({ nodes: [{ title: 'x'.repeat(100) }] }));
  eq(plan.readPlanAt(big, 's', 50), null, 'a plan over the size limit is not read');

  const { vscode } = fake.create();
  const undo = fake.install(vscode);
  fake.fresh(root);
  const views = require(path.join(root, 'src', 'workplan-view.js'));
  const tree = new views.WorkPlanProvider({ read: (session, source) => (session === 'abc12345' && source === 'other' ? p
    : session === 'newer' ? n : null) });
  tree.setScoped(true);
  tree.setFocus('abc12345', 'other');
  tree.refresh();
  const items = tree.getChildren().map((e) => tree.getTreeItem(e));
  const odd = items.find((i) => i.label === '2. newer');
  if (odd && odd.iconPath.id === 'question' && /"blocked": this version of Agent Plus does not know this state/.test(odd.description)
    && /left out of every count/.test(odd.tooltip.value) && odd.command.command === 'agentPlus.showWorkPlanDetail'
    && odd.command.arguments[0].unknown === true && items.find((i) => i.label === '1. known').iconPath.id === 'circle-large-outline'
    && items[0].id.startsWith('other/abc12345/')) {
    ok('a row in an unknown state says this version does not know it');
  } else bad(`unknown state row: ${JSON.stringify(odd)}`);
  tree.setFocus('newer', 'other');
  tree.refresh();
  const top = tree.getChildren().map((e) => tree.getTreeItem(e));
  eq([top[0].label, top[0].description, top[1].label], ['This plan is in a newer format', 'format 3; this version reads 1', '1. x'],
    'a plan in a newer format gets a row saying so above its rows');
  tree.setProblem({ title: 'The work plan plugin is not installed', description: 'click to install', detail: 'why', command: 'x.install', arguments: [] });
  const withNotice = tree.getChildren().map((e) => tree.getTreeItem(e));
  eq([withNotice[0].label, withNotice[0].command.command, withNotice[0].tooltip], ['The work plan plugin is not installed', 'x.install',
    'The work plan plugin is not installed\n\nclick to install\n\nwhy'], 'a source\'s notice is the first row, and its hover has the title, the description and the detail');
  eq(tree.setProblem({ title: 'The work plan plugin is not installed', description: 'click to install', detail: 'why', command: 'x.install', arguments: [] }), false,
    'the same notice again changes nothing');
  tree.setFocus('', 'other');
  tree.setProblem(null);
  tree.refresh();
  eq(tree.getChildren(), [], 'a source\'s tab with no conversation yet shows an empty view');
  {
    const timedFile = path.join(dir, 'timed.json');
    const now = Date.now();
    fs.writeFileSync(timedFile, JSON.stringify({ nodes: [
      { title: 'Rewrite the parser', state: 'doing', opened: new Date(now - 3 * 3600e3).toISOString(), since: new Date(now - 10 * 60e3).toISOString() },
      { title: 'Update the changelog', state: 'todo', opened: new Date(now - 3600e3).toISOString() },
    ] }));
    const timed = plan.readPlanAt(timedFile, 'timed');
    const own = new views.WorkPlanProvider({ read: (session) => (session === 'timed' ? timed : null) });
    own.setScoped(true);
    own.setFocus('timed', 'other');
    own.refresh();
    const said = new Map(own.getChildren().map((e) => own.getTreeItem(e)).map((i) => [i.label.replace(/^\d+\. /, ''), i.description]));
    const doing = said.get('Rewrite the parser') || '', todo = said.get('Update the changelog') || '';
    eq([/^for 10m · \d\d\/\d\d \d\d:\d\d$/.test(doing), /^\d\d\/\d\d \d\d:\d\d$/.test(todo)], [true, true],
      'a doing row gives its duration before the time it was opened, since a narrow view cuts a description from its end; a todo row shows only the time it was opened');
  }

  /* The archive beside a plan is parsed again only when it has changed, and the rows taken from it are copies. */
  {
    const adir = tmp('archived-plans');
    const pfile = path.join(adir, 'a.json');
    const cfile = plan.closedFileOf(pfile);
    fs.mkdirSync(path.dirname(cfile), { recursive: true });
    const writePlan = (title) => fs.writeFileSync(pfile, JSON.stringify({ title, nodes: [{ archived: true, state: 'done', title: 'old' }, { title: 'new', state: 'todo' }] }));
    const writeArchive = (title) => fs.writeFileSync(cfile, JSON.stringify({ nodes: [{ row: '1', title, state: 'done', note: 'kept' }] }));
    writePlan('one'); writeArchive('Old work');
    const kept = new Map();
    const real = fs.readFileSync;
    let archiveReads = 0;
    fs.readFileSync = (p, ...rest) => { if (p === cfile) archiveReads++; return real.call(fs, p, ...rest); };
    try {
      const first = plan.readPlanAt(pfile, 'a', plan.MAX_PLAN_BYTES, kept);
      writePlan('two');
      const second = plan.readPlanAt(pfile, 'a', plan.MAX_PLAN_BYTES, kept);
      const unchanged = archiveReads;
      second.nodes[0].title = 'changed by a reader';
      const third = plan.readPlanAt(pfile, 'a', plan.MAX_PLAN_BYTES, kept);
      writeArchive('Older work, longer');
      const fourth = plan.readPlanAt(pfile, 'a', plan.MAX_PLAN_BYTES, kept);
      eq([first.nodes[0].title, second.title, unchanged, third.nodes[0].title, fourth.nodes[0].title, archiveReads],
        ['Old work', 'two', 1, 'Old work', 'Older work, longer', 2],
        'a plan written again reuses its unchanged archive\'s rows without reading the archive, a row changed by a reader leaves them as they were, and a changed archive is read again');
    } finally { fs.readFileSync = real; }
  }
  undo();
};
