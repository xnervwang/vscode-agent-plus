// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * How the Conversations view draws a conversation's activity and a reply not seen (src/conversations-view.js): a dot in
 * the icon place for the activity, only the same blank space for one that has stopped, and an envelope as a file
 * decoration badge at the end of the row, so the two show together and a long title is cut before the envelope is.
 * With more than one source the dot is drawn on the source's logo (src/sourceicons.js).
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const { boot } = require('../boot');

const ENVELOPE = '\u{1F4E9}';
const ENVELOPE_TEXT = '\u2709\uFE0E';

module.exports = async ({ ok, bad, eq, tmp, root, wait }) => {
  {
    const { vscode, control } = fake.create();
    const undo = fake.install(vscode);
    fake.fresh(root);
    const cv = require(path.join(root, 'src', 'conversations-view.js'));
    const row = (id, activity, unseen, extra = {}) => Object.assign({ sourceId: 'claude-code', sessionId: id, title: 'T ' + id, cwd: '/w',
      running: true, state: 'idle', activity, unseen, questions: [], doing: [], open: 0, unknown: 0, hasPlan: false, since: 0, top: [] }, extra);
    const question = { row: '1', title: 'pick', question: 'Which one?', since: Date.now() - 1000 };
    const data = { running: [row('w', 'working', false, { dot: 'green' }), row('wu', 'working', true, { dot: 'green' }), row('b', 'background', false, { dot: 'greenRing' }),
      row('bu', 'background', true, { dot: 'greenRing' }), row('q', 'waiting', false, { state: 'needs', questions: [question], dot: 'red' }), row('s', 'stopped', false, { dot: '' }),
      row('su', 'stopped', true, { dot: '' }),
      row('logo', 'background', true, { source: { id: 'codex', label: 'Codex' }, sourceId: 'codex', icon: { light: '/i/l.svg', dark: '/i/d.svg' }, dot: 'greenRing' }),
      row('p', 'waiting', false, { state: 'prompt', dot: 'red' }), row('qr', 'working', false, { state: 'needs', questions: [question], dot: 'redRing' })],
    stopped: [], asks: 2 };
    const tree = new cv.ConversationsProvider();
    tree.set(data, '', 'en');
    const top = tree.getChildren().filter((e) => e.kind === 'conversation');
    const items = top.map((e) => tree.getTreeItem(e));
    const look = (it) => (it.iconPath && it.iconPath.id ? [it.iconPath.id, it.iconPath.color && it.iconPath.color.id] : ['logo', it.iconPath.light]);
    eq(items.map(look), [['circle-filled', 'charts.green'], ['circle-filled', 'charts.green'], ['circle', 'charts.green'], ['circle', 'charts.green'],
      ['circle-filled', 'charts.red'], ['blank', undefined], ['blank', undefined], ['logo', '/i/l.svg'], ['circle-filled', 'charts.red'], ['circle', 'charts.red']],
    'the icon slot shows only the session list\'s dot: green at work, a green ring with only background work, red for a question once stopped '
      + 'and for a dialog waiting, a red ring for a question while still at work, a blank of the same size with no dot');
    const deco = tree.decorations;
    const badge = (it) => { const d = it.resourceUri ? deco.provideFileDecoration(it.resourceUri) : undefined; return d ? d.badge : ''; };
    eq(items.map(badge).slice(0, 8), ['', ENVELOPE, '', ENVELOPE, '', '', ENVELOPE, ENVELOPE],
      'a reply not seen is an envelope badge at the row end, beside whatever the icon place shows, the logo included');
    const long = 'A conversation title far longer than any side bar is wide, '.repeat(6).trim();
    const longTree = new cv.ConversationsProvider();
    longTree.set({ running: [row('long', 'stopped', true, { title: long })], stopped: [] }, '', 'en');
    const longItem = longTree.getTreeItem(longTree.getChildren().filter((e) => e.kind === 'conversation')[0]);
    const longText = [typeof longItem.label === 'string' ? longItem.label : longItem.label.label, longItem.description || ''].join(' ');
    const longBadge = longItem.resourceUri ? longTree.decorations.provideFileDecoration(longItem.resourceUri) : undefined;
    eq([longText.includes(long.slice(0, 40)), /\u{1F4E9}|\u2709/u.test(longText), longBadge && longBadge.badge], [true, false, ENVELOPE],
      'a title too long for the row keeps the envelope out of the label VS Code cuts short: it is a badge drawn after the cut');
    {
      const order = new cv.ConversationsProvider();
      const parked = row('parked', 'stopped', false, { running: false, hasPlan: true, open: 1 });
      order.set({ running: [row('asks', 'waiting', false, { state: 'needs', questions: [question], hasPlan: true, open: 2 }), row('bare', 'working', false, { state: 'working' })],
        stopped: [parked], asks: 1 }, '', 'en');
      const said = (tree) => tree.getChildren().map((e) => tree.getTreeItem(e)).map((it) => [it.label, it.description || '']);
      const groupKid = (tree) => tree.getTreeItem(tree.getChildren(tree.getChildren().find((e) => e.kind === 'stopped'))[0]).description;
      eq([said(order), groupKid(order)],
        [[['T asks', '1 question · 2 open · needs you'], ['T bare', 'working · no work plan'], ['1 not running, with open rows', '']], '1 open · idle'],
        'a narrow view cuts a row from its end, so the questions and open rows come first, then the state, then a missing work plan; '
          + 'the Not running group starts with its count');
      order.set(order.data, '', 'zh-cn');
      eq([said(order)[2][0], groupKid(order)], ['1 个对话没在运行，计划还没做完', '1 项未完成 · 空闲'], 'and so in Chinese');
    }
    let redrawn = 0;
    deco.onDidChangeFileDecorations(() => { redrawn++; });
    control.setTheme(1);
    eq([redrawn, items.map(badge).slice(0, 8)], [1, ['', ENVELOPE_TEXT, '', ENVELOPE_TEXT, '', '', ENVELOPE_TEXT, ENVELOPE_TEXT]],
      'in a light theme the envelope is the plain one in its text form, since a colour font draws both envelopes white there, and a theme change redraws it');
    control.setTheme(4);
    eq(badge(items[1]), ENVELOPE_TEXT, 'and so in a high contrast light theme');
    control.setTheme(2);
    const d = deco.provideFileDecoration(items[1].resourceUri);
    eq([d.color, typeof d.tooltip === 'string' && d.tooltip.length > 0, deco.provideFileDecoration(vscode.Uri.file('/w/a.txt')),
      new Set(items.filter((it) => it.resourceUri).map((it) => String(it.resourceUri))).size],
    [undefined, true, undefined, 4], 'the badge has no colour of its own, so the title keeps its colour; other resources get nothing; each row has its own address');
    eq([/reply you have not read/.test(items[1].tooltip), /reply you have not read/.test(items[0].tooltip), /only background work/i.test(items[2].tooltip)],
      [true, false, true], 'the tooltip says in words what the envelope and the ring mean');
    const conversations = require(path.join(root, 'src', 'conversations.js'));
    const now = Date.now();
    const at = (o, plan) => conversations.entry(Object.assign({ sessionId: 'x', cwd: '/w', running: true, state: 'working', activity: 'working', lastUserAt: now - 60e3 }, o), plan, true).dot;
    const asked = { nodes: [{ title: 'pick', state: 'waiting', waitingOn: 'user', question: 'Which?', since: now - 1000 }] };
    eq([at({}), at({ activity: 'background' }), at({ activity: 'waiting', state: 'prompt', waitingFor: { kind: 'permission', tool: 'Bash' } }), at({ running: false, activity: 'stopped' }, asked),
      at({}, asked), at({ activity: 'background' }, asked), at({ running: false }), at({ running: false, lastUserAt: now }, asked)],
    ['green', 'greenRing', 'red', 'red', 'redRing', 'redRing', '', ''],
    'a conversation\'s dot comes from what the agent is doing and a question put after the user last wrote, as in the session list: '
      + 'a dialog waiting is red like a question');
    const q = tree.getTreeItem(tree.getChildren(top[4])[0]);
    eq([q.iconPath.id, q.iconPath.color.id], ['question', 'charts.yellow'], 'a question row keeps its question mark, drawn in amber');
    const put = conversations.entry({ sessionId: 'x', cwd: '/w', running: true, state: 'working', activity: 'working', lastUserAt: now - 60e3 }, asked, true);
    eq([put.state, put.turn], ['needs', 'working'], 'a question put after the user last wrote sets a running conversation\'s state to needs, and its turn is still working');
    const draw = { row: '2', title: 'draw', since: now - 60e3 };
    const turns = new cv.ConversationsProvider();
    turns.set({ running: [row('qt', 'working', false, { state: 'needs', turn: 'working', questions: [question], doing: [draw], dot: 'redRing' }),
      row('qi', 'waiting', false, { state: 'needs', turn: 'idle', questions: [question], doing: [draw], dot: 'red' })], stopped: [] }, '', 'en');
    const [busy, idle] = turns.getChildren().filter((e) => e.kind === 'conversation')
      .map((e) => turns.getTreeItem(turns.getChildren(e).find((k) => k.kind === 'doing')));
    eq([busy.iconPath.id, /^doing for /.test(busy.description), idle.iconPath.id, /conversation idle/.test(idle.description)], ['play', true, 'debug-pause', true],
      'a doing row is drawn at work while its conversation\'s turn runs, even with a new question, and paused once the turn is over');
    tree.set(data, '', 'zh-cn');
    const zh = tree.getTreeItem(tree.getChildren().filter((e) => e.kind === 'conversation')[1]);
    eq(deco.provideFileDecoration(zh.resourceUri).tooltip === d.tooltip, false, 'the badge\'s tooltip follows the view\'s language');
    undo();
  }

  {
    const icons = require(path.join(root, 'src', 'sourceicons.js'));
    const idir = tmp('icons');
    const logo = path.join(idir, 'l.svg');
    fs.writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h4"/></svg>');
    const read = (activity) => {
      const f = icons.iconsFor({ light: logo, dark: logo }, activity, path.join(idir, 'out'), new Map());
      return f ? [fs.readFileSync(f.light, 'utf8'), fs.readFileSync(f.dark, 'utf8')] : null;
    };
    const [wl, wd] = read('green'), [bl, bd] = read('greenRing'), [ql, qd] = read('red'), [sl] = read(''), [rl] = read('redRing');
    /* The dot is the circle after the masked logo; the mask has one of its own. */
    const circle = (svg) => (/<\/g><circle\b[^>]*>/.exec(svg) || [''])[0];
    eq([circle(wl).includes('fill="#388a34"'), circle(wd).includes('fill="#89d185"'), circle(bl).includes('stroke="#388a34"') && circle(bl).includes('fill="none"'),
      circle(bd).includes('stroke="#89d185"'), circle(ql).includes('fill="#e51400"'), circle(qd).includes('fill="#f14c4c"'), /<circle|mask/.test(sl),
      circle(rl).includes('stroke="#e51400"') && circle(rl).includes('fill="none"')],
    [true, true, true, true, true, true, false, true],
    'a logo carries the session list\'s dot in each of its four looks, and is drawn whole when there is no dot');
    eq([read('unread'), read('working'), read('waiting'), read('blue')], [null, null, null, null], 'state and activity names are not drawn, nor a dot the list no longer has');
  }

  {
    const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 100000 } });
    const { vscode, control } = b;
    const ws = tmp('ws');
    vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
    const logo = path.join(tmp('logo'), 'l.svg');
    fs.writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h4"/></svg>');
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code',
      listConversations: async () => [{ sessionId: 'c1', title: 'Claude', cwd: ws, state: 'working', activity: 'working', unseen: true }] });
    b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', logo: { light: { fsPath: logo }, dark: { fsPath: logo } },
      listConversations: async () => [{ sessionId: 'x1', title: 'Codex', cwd: ws, state: 'idle', activity: 'background' }] });
    await wait(150);
    const conv = control.state.views['agentPlus.conversations'].provider;
    const rows = conv.getChildren().filter((e) => e.kind === 'conversation').map((e) => conv.getTreeItem(e));
    const claude = rows.find((r) => r.label === 'Claude'), codex = rows.find((r) => r.label === 'Codex');
    const provider = control.state.decorations[0];
    if (control.state.decorations.length === 1 && claude && codex && claude.resourceUri && !codex.resourceUri
      && provider.provideFileDecoration(claude.resourceUri).badge === ENVELOPE
      && /stroke=/.test(fs.readFileSync(codex.iconPath.light.fsPath, 'utf8'))) {
      ok('a running window registers the envelope badges, and draws a source\'s logo with the ring of its activity');
    } else bad(`rows ${JSON.stringify([control.state.decorations.length, rows])}`);
    b.close();
    eq(control.state.decorations.length, 0, 'closing the window takes the badges away');
  }
};
