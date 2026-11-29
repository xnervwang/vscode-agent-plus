// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The count of the conversations that need the user (src/views.js needing, src/session-rules.js needsYou), shown in four
 * places: the status bar entry, the Conversations view's badge, the session list's Needs you count and the session
 * list's badge. A source with a session list here: a conversation waiting for a dialog, one stopped with a question in
 * its plan, one asking while a turn runs, the one in front waiting, each counts once in all four, and they change
 * together when a plan gains or loses a question or another window reports a wait for a conversation of this project.
 * The window writes what its list counts and hides into its attention file (src/attention.js). Conversations of another
 * project that another window's list counts, or that wait with no list claiming them, add to the status bar entry and
 * the Conversations view's badge only; one that window's list hides, or one this window's list has, adds nothing.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  /* Two windows' attention files: each reads what the other's session list counts and hides, and not its own. */
  {
    const at = require(path.join(root, 'src', 'attention.js'));
    const adir = tmp('attention-two');
    const mk = (windowId, canWrite = () => true) => at.createAttention({ dir: adir, windowId, focused: () => false, canWrite, show: () => {},
      settings: () => ({ enabled: true, finished: true, waiting: true }) });
    const a = mk('aa-00000001'), c = mk('cc-00000002'), r = mk('rr-00000003', () => false);
    a.setNeeds({ project: 'alpha', rows: [{ sourceId: 's', sessionId: '1', title: 'One', cwd: '/a', dialog: true, questions: 2,
      waitingFor: { kind: 'permission', tool: 'Bash' } }], quiet: [['s', '2']] });
    r.setNeeds({ project: 'restricted', rows: [{ sourceId: 's', sessionId: '3', title: 'Three', cwd: '/r' }], quiet: [] });
    a.refresh();
    c.refresh();
    const got = c.elsewhere();
    eq([got.rows.map((x) => [x.sessionId, x.title, x.cwd, x.project, x.dialog, x.questions, x.waitingFor && x.waitingFor.tool]), [...got.quiet],
      a.elsewhere().rows.length, fs.readdirSync(adir).sort()],
    [[['1', 'One', '/a', 'alpha', true, 2, 'Bash']], [JSON.stringify(['s', '2'])], 0, ['aa-00000001.json']],
    'a window reads what another window\'s session list counts and hides, with its project, and not its own; a window in Restricted Mode writes none');
    for (const w of [a, c, r]) w.dispose();
  }

  const fake = require(path.join(root, 'test', 'fake-vscode.js'));
  const ws = tmp('ws'), plans = tmp('plans');
  let views = null;
  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
    attentionWarmupMs: 0, attentionBatchMs: 10, debounceMs: 10 }, views: (h, o) => (views = require(path.join(root, 'src', 'views.js')).create(h, o)) });
  const { vscode, control } = b;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  /* The window has the focus, so the conversation in front is the one the user looks at. */
  vscode.window.state = { focused: true };
  const now = Date.now(), user = now - 3600e3;
  const iso = (ms) => new Date(ms).toISOString();
  const plan = (id, asked) => fs.writeFileSync(path.join(plans, id + '.json'), JSON.stringify({ nodes: [{ title: 'build', state: 'doing' }]
    .concat(asked ? [{ title: 'ask', state: 'waiting', waitingOn: 'user', question: 'Which one?', asked: iso(asked) }] : []) }));
  plan('dialog', 0);
  plan('stopped', now - 60e3);
  plan('busy', now - 60e3);
  plan('old', user - 86400e3);
  plan('quiet', 0);
  plan('kid', 0);
  plan('front', 0);
  const base = { cwd: ws, lastUserAt: user, createdAt: now - 7200e3 };
  let list = [
    { sessionId: 'dialog', title: 'Dialog', state: 'prompt', activity: 'waiting', running: true, lastActiveAt: now - 1000, waitingFor: { kind: 'permission', tool: 'Bash' } },
    { sessionId: 'stopped', title: 'Stopped with a question', state: 'idle', activity: 'stopped', running: false, lastActiveAt: now - 2000 },
    { sessionId: 'busy', title: 'Asks while working', state: 'working', activity: 'working', running: true, lastActiveAt: now - 3000 },
    { sessionId: 'old', title: 'Asked before the last message', state: 'idle', activity: 'stopped', running: true, lastActiveAt: now - 4000 },
    { sessionId: 'quiet', title: 'Quiet', state: 'idle', activity: 'stopped', running: true, lastActiveAt: now - 5000 },
    { sessionId: 'kid', title: 'A sub-agent waiting', kind: 'subagent', parentId: 'busy', state: 'prompt', activity: 'waiting', running: true, lastActiveAt: now - 6000,
      waitingFor: { kind: 'permission', tool: 'Bash' } },
    { sessionId: 'front', title: 'In front, waiting', state: 'prompt', activity: 'waiting', running: true, lastActiveAt: now - 7000, waitingFor: { kind: 'choice' } },
  ].map((c) => Object.assign({}, base, c));
  /* Conversations the source's list of conversations reports waiting while its session list has them stopped. */
  const lagging = new Set();
  const changed = new vscode.EventEmitter();
  const frontTab = { label: 'In front, waiting', input: { source: 'codex', sid: 'front' } };
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['sessions'], planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
    sessionForTab: (tab) => (tab && tab.input && tab.input.source === 'codex' ? tab.input.sid : null), isFocused: (id) => id === 'front',
    listConversations: async () => list.map((c) => Object.assign({}, c, lagging.has(c.sessionId)
      ? { state: 'prompt', activity: 'waiting', waitingFor: { kind: 'permission', tool: 'Bash' } } : {})), onDidChangeConversations: changed.event,
    listSessions: async () => ({ sessions: list.map((c) => Object.assign({}, c)), cursor: null }), onDidChangeSessions: changed.event,
    sessionActions: { open: ['tab'], create: [], rename: false, delete: false, own: [] },
    runSessionAction: async (action, ids) => ({ results: ids.map((id) => ({ sessionId: id, outcome: 'done' })) }) });
  control.setTabs([frontTab], 0);

  /* The session list's webview view, as VS Code would hand it to the provider. */
  const sent = [];
  const view = { visible: true, badge: undefined,
    webview: { options: {}, html: '', cspSource: 'vscode-resource:', asWebviewUri: (u) => `webview:${u.path}`,
      postMessage: async (m) => { sent.push(m); return true; }, onDidReceiveMessage: () => ({ dispose() {} }) },
    onDidChangeVisibility: new fake.EventEmitter().event, onDidDispose: new fake.EventEmitter().event };
  control.state.webviews['agentPlus.sessions'].resolveWebviewView(view);

  const entry = () => control.state.status.find((i) => i.id === 'agentPlus.conversations');
  const four = () => {
    const e = entry(), m = /(\d+) conversations? needs? you/.exec((e && e.shown && e.text) || '');
    const tab = control.state.views['agentPlus.conversations'].badge;
    return [m ? Number(m[1]) : 0, tab ? tab.value : 0, views.sessionList.model().counts.needs, view.badge ? view.badge.value : 0];
  };
  const settle = async (n) => { for (let t = 0; t < 5000 && four().join() !== [n, n, n, n].join(); t += 20) await wait(20); return four(); };
  /* While a change goes through, every look at the four finds them equal. */
  const watchAll = async (ms) => {
    const seen = [];
    for (let t = 0; t < ms; t += 5) { seen.push(four()); await wait(5); }
    return seen.filter((x) => new Set(x).size !== 1);
  };

  eq(await settle(4), [4, 4, 4, 4], 'the status bar, the Conversations tab\'s badge, the session list\'s Needs you count and its badge all say 4');
  const m = views.sessionList.model();
  const dot = (id) => (m.sections.flatMap((s) => s.rows).find((r) => r.id === id) || {}).dot;
  eq(['dialog', 'stopped', 'busy', 'old', 'quiet', 'front'].map(dot), ['red', 'red', 'redRing', '', '', 'red'],
    'those four are the red dots and the red ring: a dialog, a question once stopped, a question while working, and the one in front waiting; '
      + 'a question from before the user\'s last message and a quiet one have none');
  const tip = entry().tooltip.split('\n');
  eq([tip[0], tip.includes('Stopped with a question · 1 question'), tip.includes('Asks while working · 1 question'), tip.includes('Dialog (approve Bash)'),
    tip.some((l) => l.startsWith('In front, waiting')), tip.some((l) => l.startsWith('A sub-agent'))], ['4 conversations need you:', true, true, true, true, false],
  'the hover names each of the four once, the questions apart from the dialogs, and not the sub-agent the list hides');
  eq(views.sessionList.needing().map((r) => r.sessionId).sort(), ['busy', 'dialog', 'front', 'stopped'],
    'the status bar counts what the list\'s Needs you keeps; the waiting sub-agent, hidden from the list, is in neither');

  /* A question added to a plan: all four move together. */
  plan('quiet', Date.now());
  control.state.watchers.forEach((w) => w.fire('change'));
  const during = watchAll(400);
  eq(await settle(5), [5, 5, 5, 5], 'a question added to a plan counts in all four');
  eq(await during, [], 'and at no moment while it went through did two of them differ');
  /* Another window reports a wait the source has not listed yet. */
  const dir = path.join(b.home, 'attention');
  fs.mkdirSync(dir, { recursive: true });
  const other = path.join(dir, `${Date.now().toString(36)}-0123abcd.json`);
  fs.writeFileSync(other, JSON.stringify({ format: 1, at: Date.now(), front: [], settled: [], items: [
    { sourceId: 'codex', sessionId: 'old', title: 'Asked before the last message', state: 'prompt', activity: 'waiting', unseen: false, here: true,
      waitingFor: { kind: 'permission', tool: 'Edit' } }] }));
  const during2 = watchAll(400);
  eq(await settle(6), [6, 6, 6, 6], 'a wait another window reports counts in all four');
  eq(await during2, [], 'again with no moment where they differed');
  eq((views.sessionList.model().sections.flatMap((s) => s.rows).find((r) => r.id === 'old') || {}).dot, 'red', 'and its row in the list turns red with it');
  fs.unlinkSync(other);
  plan('stopped', 0);
  plan('quiet', 0);
  list = list.map((c) => (c.sessionId === 'dialog' ? Object.assign({}, c, { state: 'idle', activity: 'stopped', waitingFor: null }) : c));
  changed.fire();
  control.state.watchers.forEach((w) => w.fire('change'));
  eq(await settle(2), [2, 2, 2, 2], 'answered and approved, they leave all four together');

  /* What this window's list counts and hides goes into its attention file, with its project. */
  const own = () => {
    const n = fs.readdirSync(dir).find((x) => /\.json$/.test(x) && path.join(dir, x) !== other);
    try { return n ? JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) : {}; } catch (_) { return {}; }
  };
  const written = () => { const d = own(); return [(d.needs || []).map((r) => r.sessionId).sort(), d.quiet || [], d.project]; };
  for (let t = 0; t < 5000 && written()[0].join() !== 'busy,front'; t += 20) await wait(20);
  eq(written(), [['busy', 'front'], [['codex', 'kid']], views.sessionList.project().label],
    'the window writes the conversations its list counts, the waiting sub-agent it hides, and its project\'s name');

  /* A window of another project: what its list counts, one it hides, and a wait no list claims. */
  const away = path.join(dir, `${Date.now().toString(36)}-89abcdef.json`);
  const ago = Date.now() - 60e3;
  fs.writeFileSync(away, JSON.stringify({ format: 1, at: Date.now(), front: [], settled: [], project: 'billing',
    needs: [{ sourceId: 'codex', sessionId: 'far', title: 'Far, stopped with a question', cwd: '/x/billing', dialog: false, questions: 1 },
      { sourceId: 'codex', sessionId: 'old', title: 'Asked before the last message', cwd: ws, dialog: false, questions: 1 }],
    quiet: [['codex', 'far-kid']],
    items: [
      { sourceId: 'codex', sessionId: 'far-kid', title: 'Hidden over there', cwd: '/x/billing', state: 'prompt', activity: 'waiting', unseen: false,
        lastActiveAt: ago, waitingFor: { kind: 'permission', tool: 'Bash' } },
      { sourceId: 'codex', sessionId: 'lone', title: 'No list has it', cwd: '/x/scripts', state: 'prompt', activity: 'waiting', unseen: false,
        lastActiveAt: ago, waitingFor: { kind: 'permission', tool: 'Edit' } }] }));
  const awayAll = async (ms) => {
    const seen = [];
    for (let t = 0; t < ms; t += 5) { seen.push(four()); await wait(5); }
    return seen.filter((x) => x[0] !== x[1] || x[2] !== 2 || x[3] !== 2);
  };
  const during3 = awayAll(400);
  const want = async (w) => { for (let t = 0; t < 5000 && four().join() !== w.join(); t += 20) await wait(20); return four(); };
  eq(await want([4, 4, 2, 2]), [4, 4, 2, 2],
    'another project\'s conversations count in the status bar and the Conversations tab\'s badge only: the one its list counts and the wait no list claims');
  eq(await during3, [], 'the status bar and the tab\'s badge agree at every moment, and the session list keeps its count');
  const tip2 = entry().tooltip.split('\n');
  eq([tip2[0], tip2.includes('Far, stopped with a question · 1 question · in billing'), tip2.includes('No list has it (approve Edit) · in scripts'),
    tip2.some((l) => l.startsWith('Hidden over there')), tip2.some((l) => l.startsWith('Asked before the last message')),
    tip2.some((l) => l.startsWith('In front, waiting') && !l.includes(' · in '))],
  ['4 conversations need you:', true, true, false, false, true],
  'the hover names the project of each conversation of another project, leaves out the one that project\'s list hides and the one this list has, '
    + 'and names no project for this one\'s');
  let picked = null;
  vscode.window.showQuickPick = async (items) => { picked = items.map((x) => [x.label, x.description]); return undefined; };
  await vscode.commands.executeCommand('agentPlus.showAttention');
  eq((picked || []).filter((p) => /in billing|in scripts/.test(p[1])).map((p) => p[0]).sort(), ['Far, stopped with a question', 'No list has it'],
    'the list a click on the entry opens names the project of each of them too');
  fs.unlinkSync(away);
  eq(await want([2, 2, 2, 2]), [2, 2, 2, 2], 'once that window is gone, the four agree again');

  /* A wait only this window's own attention file holds, which its session list no longer shows: what a tab closed right
     after its wait was answered leaves while the lists catch up. The row follows the session list, and nothing counts it. */
  lagging.add('quiet');
  changed.fire();
  const ownWait = () => (own().items || []).some((x) => x.sessionId === 'quiet' && x.activity === 'waiting');
  for (let t = 0; t < 5000 && !ownWait(); t += 20) await wait(20);
  const during5 = watchAll(400);
  eq(await during5, [], 'while only this window reports it waiting, the four never differ');
  const quietDot = (views.sessionList.model().sections.flatMap((s) => s.rows).find((r) => r.id === 'quiet') || {}).dot;
  eq([ownWait(), four(), quietDot], [true, [2, 2, 2, 2], ''],
    'a wait only this window\'s own file reports does not turn its session list row red or add to the count');
  b.close();
};
