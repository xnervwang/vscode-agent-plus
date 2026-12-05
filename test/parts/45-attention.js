// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Conversations that need the user, across windows (src/attention.js): each window writes what its sources report, only
 * the window with the focus shows notifications, changes that come close together are shown at once with one
 * notification for each conversation, and a window that reloads does not repeat what it already showed. The
 * conversations here carry only `state`, which gives their activity; 47-attention-activity.js has the activity rules
 * themselves.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');
const fake = require('../fake-vscode');

const conv = (id, state, title = id) => ({ sessionId: id, state, title, cwd: '/w', running: true });

module.exports = async ({ eq, tmp, root, wait }) => {
  const at = require(path.join(root, 'src', 'attention.js'));
  const dir = path.join(tmp('shared'), 'attention');
  let clock = 1000000;
  const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
  const settings = { enabled: true, finished: true, waiting: true };
  const windows = {};
  const make = (name, { focused = false, looking = () => false } = {}) => {
    const w = { name, focused, shown: [], painted: [] };
    w.att = at.createAttention({ dir, windowId: `${name}-0000000${Object.keys(windows).length}`, now: () => clock, focused: () => w.focused,
      lookedAt: looking, settings: () => settings, warmupMs: 0, batchMs: 10,
      show: (text, item) => { w.shown.push({ text, id: item.sessionId }); },
      paint: (items) => { w.painted = items.map((it) => `${it.sessionId}:${it.kind}`); } });
    windows[name] = w;
    return w;
  };
  const lists = (...cs) => [{ sourceId: 'codex', label: 'Codex', conversations: cs }];
  /* The notifications a window has shown since the last call. */
  const fresh = (w) => w.shown.splice(0).map((n) => n.text);

  const a = make('a'), b = make('b', { focused: true });
  a.att.publish(lists(conv('x', 'working'), conv('y', 'idle')));
  a.att.refresh(); b.att.refresh();
  eq([fs.readdirSync(dir).length, b.painted], [1, []], 'a window writes a file of its own; nothing needs the user yet');

  a.att.publish(lists(conv('x', 'prompt', 'Fix the build'), conv('y', 'idle')));
  a.att.refresh(); b.att.refresh();
  await settle();
  eq([fresh(a), fresh(b), a.painted, b.painted], [[], ['"Fix the build" is waiting for you.'], ['x:waiting'], ['x:waiting']],
    'a permission prompt in one window is shown by the window with the focus alone, and counted in both');

  a.att.publish(lists(conv('x', 'working', 'Fix the build'), conv('y', 'working', 'Write the docs')));
  a.att.refresh(); b.att.refresh();
  a.att.publish(lists(conv('x', 'unread', 'Fix the build'), conv('y', 'unread', 'Write the docs')));
  a.att.refresh(); b.att.refresh();
  clock += at.STABLE_MS;
  a.att.refresh(); b.att.refresh();
  await settle();
  eq([b.shown.map((n) => n.id), fresh(b)], [['x', 'y'], ['"Fix the build" finished.', '"Write the docs" finished.']],
    'two that finish together get a notification each, each naming its own conversation');

  a.att.publish(lists(conv('x', 'idle'), conv('y', 'unread', 'Write the docs')));
  a.att.refresh(); b.att.refresh();
  await settle();
  eq([fresh(b), b.painted], [[], ['y:finished']], 'once one of them is read, nothing new is shown, and the count holds only the other one');

  b.focused = false;
  a.att.publish(lists(conv('x', 'prompt', 'Fix the build'), conv('y', 'unread', 'Write the docs')));
  a.att.refresh(); b.att.refresh();
  await settle();
  eq([fresh(a).length, fresh(b).length, b.painted.sort()], [0, 0, ['x:waiting', 'y:finished']],
    'with no window focused nothing is shown, and the status bar still counts');

  const c = make('c', { focused: true, looking: (it) => it.sessionId === 'z' });
  c.att.refresh();
  await settle();
  fresh(c);
  a.att.publish(lists(conv('x', 'prompt'), conv('y', 'unread'), conv('z', 'working', 'Seen here')));
  a.att.refresh(); c.att.refresh();
  a.att.publish(lists(conv('x', 'prompt'), conv('y', 'unread'), conv('z', 'unread', 'Seen here')));
  a.att.refresh(); c.att.refresh();
  clock += at.STABLE_MS;
  c.att.refresh();
  await settle();
  eq(fresh(c), [], 'a conversation the focused window shows in front is not announced there');

  /* The window that reported them reloads: its file goes, and the new one reports the same states. */
  a.att.dispose();
  c.att.refresh();
  const a2 = make('a2');
  a2.att.publish(lists(conv('x', 'prompt'), conv('y', 'unread'), conv('z', 'unread')));
  c.att.refresh();
  await settle();
  eq([fs.existsSync(path.join(dir, 'a-00000000.json')), fresh(c)], [false, []],
    'a window that closes takes its file with it, and what its next copy reports again is not announced again');

  settings.finished = false;
  a2.att.publish(lists(conv('x', 'prompt'), conv('y', 'unread'), conv('z', 'unread'), conv('w', 'working', 'Quiet')));
  a2.att.refresh(); c.att.refresh();
  a2.att.publish(lists(conv('x', 'prompt'), conv('y', 'unread'), conv('z', 'unread'), conv('w', 'unread', 'Quiet')));
  a2.att.refresh(); c.att.refresh();
  clock += at.STABLE_MS;
  c.att.refresh();
  await settle();
  eq(fresh(c), [], 'with finished turns turned off, a finished one is not announced');
  settings.finished = true;
  settings.enabled = false;
  a2.att.publish(lists(conv('v', 'prompt', 'Off')));
  c.att.refresh();
  await settle();
  eq([fresh(c), c.painted], [[], []], 'with notifications off, nothing is shown or counted');
  settings.enabled = true;

  clock += at.STALE_MS + 1;
  c.att.refresh();
  eq(c.painted, [], 'a file not written for a minute is a window that has gone');

  const quiet = at.createAttention({ dir: path.join(tmp('ro'), 'attention'), windowId: 'ro-00000000', now: () => clock, focused: () => true,
    settings: () => settings, canWrite: () => false, show: () => {} });
  quiet.publish(lists(conv('x', 'prompt')));
  eq(fs.existsSync(path.join(tmp('ro'), 'attention')), false, 'in Restricted Mode a window writes nothing');

  const warm = at.createAttention({ dir, windowId: 'wa-00000000', now: () => clock, focused: () => true, settings: () => settings,
    batchMs: 10, show: (t) => { warmShown.push(t); } });
  const warmShown = [];
  a2.att.publish(lists(conv('q', 'prompt', 'Old')));
  warm.refresh();
  await settle();
  eq(warmShown, [], 'what a window finds in its first seconds was there before it started, and is not announced');
  for (const w of [b, c, a2]) w.att.dispose();
  warm.dispose();

  /* The user looking at a conversation in the window with the focus. */
  const win = (wdir, name, focus, looking) => {
    const w = { focused: focus, looking, shown: [], painted: [] };
    w.att = at.createAttention({ dir: wdir, windowId: `${name}-00000000`, now: () => clock,
      focused: () => w.focused, lookedAt: (it) => w.looking.includes(it.sessionId), settings: () => settings, warmupMs: 0, batchMs: 10,
      show: (text) => { w.shown.push({ text }); },
      paint: (items) => { w.painted = items.map((it) => `${it.sessionId}:${it.kind}`).sort(); } });
    return w;
  };
  const solo = win(path.join(tmp('solo'), 'attention'), 's', true, ['solo']);
  solo.att.publish(lists(conv('solo', 'working', 'Solo')));
  solo.att.refresh();
  solo.att.publish(lists(conv('solo', 'unread', 'Solo')));
  solo.att.refresh();
  clock += at.STABLE_MS;
  solo.att.refresh();
  await settle();
  solo.att.refresh();
  eq([solo.shown.length, solo.painted], [0, []], 'one window with one conversation, watched until its turn finishes: no notification and no count');

  const fdir = path.join(tmp('front'), 'attention');
  const p = win(fdir, 'p', true, ['mine']), q = win(fdir, 'q', false, []);
  p.att.publish(lists(conv('mine', 'prompt', 'Mine'), conv('other', 'prompt', 'Other')));
  p.att.refresh(); q.att.refresh();
  await settle();
  p.att.refresh(); q.att.refresh();
  eq([fresh(p), p.painted, q.painted], [['"Other" is waiting for you.'], ['other:waiting'], ['other:waiting']],
    'a conversation waiting in front of the user in the focused window is neither announced nor counted, there or in another window');
  p.looking = ['other'];
  p.att.refresh(); q.att.refresh();
  await settle();
  eq([fresh(p), p.painted, q.painted], [[], ['mine:waiting'], ['mine:waiting']],
    'bringing the other to the front stops counting it, and the one the user left is counted again without being announced');
  p.focused = false;
  p.att.refresh(); q.att.refresh();
  await settle();
  eq([fresh(p), p.painted, q.painted], [[], ['mine:waiting', 'other:waiting'], ['mine:waiting', 'other:waiting']],
    'once no window has the focus, both count again, and neither is announced');
  for (const w of [solo, p, q]) w.att.dispose();

  /* In a running window: a plain message with an Open and a Dismiss button for each conversation. */
  {
    const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
      attentionWarmupMs: 0, attentionBatchMs: 10 } });
    const { vscode, control } = b;
    vscode.window.state = { focused: true };
    control.state.answers.push(['is waiting for you', 'Open']);
    const opened = [];
    let listed = [{ sessionId: 'n', title: 'Needs you', cwd: '/w', state: 'prompt', activity: 'waiting', running: true }];
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', listConversations: async () => [],
      listAllConversations: async () => listed, open: async (id) => { opened.push(id); return 'here'; } });
    const said = () => control.state.said.filter((m) => /need|waiting|finished/.test(m.message)).map((m) => [m.kind, m.message, m.buttons]);
    for (let i = 0; i < 100 && !(said().length && opened.length); i++) await wait(50);
    eq([said(), opened], [[['info', '"Needs you" is waiting for you.', ['Open', 'Dismiss']]], ['n']],
      'one conversation gets a plain message with Open and Dismiss, and Open opens it');
    b.close();
    const two = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
      attentionWarmupMs: 0, attentionBatchMs: 10 } });
    two.vscode.window.state = { focused: true };
    two.control.state.answers.push(['is waiting for you', 'Open']);
    const openedTwo = [];
    listed = [{ sessionId: 'p', title: 'One', cwd: '/w', state: 'prompt', activity: 'waiting', running: true },
      { sessionId: 'q', title: 'Two', cwd: '/w', state: 'prompt', activity: 'waiting', running: true }];
    two.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', listConversations: async () => [],
      listAllConversations: async () => listed, open: async (id) => { openedTwo.push(id); return 'here'; } });
    const saidTwo = () => two.control.state.said.filter((m) => /need|waiting|finished/.test(m.message)).map((m) => [m.message, m.buttons]);
    for (let i = 0; i < 100 && !(saidTwo().length >= 2 && openedTwo.length >= 2); i++) await wait(50);
    await wait(200);
    eq([saidTwo(), openedTwo.slice().sort()], [[['"One" is waiting for you.', ['Open', 'Dismiss']], ['"Two" is waiting for you.', ['Open', 'Dismiss']]], ['p', 'q']],
      'two that start to wait together get one notification each with Open and Dismiss, and each Open opens its own conversation');
    two.close();
  }

  /* A refresh asks a source about each of this window's tabs once, however many conversations the windows report. */
  {
    let views = null;
    const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
      attentionWarmupMs: 0, attentionBatchMs: 10 }, views: (h, o) => (views = require(path.join(root, 'src', 'views.js')).create(h, o)) });
    const { vscode, control } = b;
    let asked = 0;
    const waiting = ['w1', 'w2', 'w3', 'w4'].map((id) => ({ sessionId: id, title: id, cwd: '/w', state: 'prompt', activity: 'waiting', running: true }));
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', listConversations: async () => [],
      listAllConversations: async () => waiting, sessionForTab: (tab) => { asked++; return tab && tab.input && tab.input.sid ? tab.input.sid : null; } });
    control.setTabs(['t1', 't2', 'w1'].map((sid) => ({ label: sid, input: { sid } })), 0);
    for (let i = 0; i < 100 && views._parts.needs.all().length < 4; i++) await wait(30);
    asked = 0;
    views._parts.needs.refresh();
    eq([views._parts.needs.all().length, asked], [4, 3], 'one refresh with four conversations reported asks about each of the three tabs once');
    b.close();
  }

  /* Titles in the shared files: a steward's gets its crown again, marks left in a title are taken out. */
  const tdir = path.join(tmp('titles'), 'attention');
  fs.mkdirSync(tdir, { recursive: true });
  const item = (id, title, extra) => Object.assign({ sourceId: 'claude-code', source: 'Claude Code', sessionId: id, state: 'prompt',
    activity: 'waiting', unseen: false, title, cwd: '/w' }, extra);
  fs.writeFileSync(path.join(tdir, 'n1-00000000.json'), JSON.stringify({ format: 1, at: clock, front: [], items: [
    item('s', 'Steward \u{1F6CE}\uFE0F', { steward: true }), item('o', '\u{1F451} Old steward'), item('p', 'Plain \u2709\uFE0F', { steward: false })] }));
  eq([...at.readAll(tdir, clock).merged.values()].map((it) => [it.sessionId, it.title]),
    [['s', 'Steward \u{1F451}'], ['o', 'Old steward \u{1F451}'], ['p', 'Plain']],
    'a title read from a window\'s file is drawn again, a steward\'s with one crown after it; a title from an older window that carries a crown is taken as a steward\'s');
  /* A window's file that cannot be read for a moment, as on Windows while that window renames its new copy into place. */
  {
    const kept = new Map();
    const file = path.join(tdir, 'n1-00000000.json');
    const good = fs.readFileSync(file, 'utf8');
    const ids = (r) => [...r.merged.values()].map((it) => it.sessionId);
    eq(ids(at.readAll(tdir, clock, kept)), ['s', 'o', 'p'], 'a window\'s file read whole is kept');
    const real = fs.readFileSync;
    let reads = 0;
    fs.readFileSync = (p, ...rest) => { if (p === file) reads++; return real.call(fs, p, ...rest); };
    let again, rewritten;
    try {
      again = ids(at.readAll(tdir, clock, kept));
      const unchanged = reads;
      fs.writeFileSync(file, good.replace('"Plain', '"Plainer'));
      rewritten = [unchanged, [...at.readAll(tdir, clock, kept).merged.values()].map((it) => it.title).pop(), reads];
    } finally { fs.readFileSync = real; }
    eq([again, rewritten], [['s', 'o', 'p'], [0, 'Plainer', 1]], 'a file that has not changed is not read again, and one that has is');
    fs.writeFileSync(file, good);
    at.readAll(tdir, clock, kept);
    fs.writeFileSync(file, good.slice(0, 20));
    eq([ids(at.readAll(tdir, clock, kept)), ids(at.readAll(tdir, clock))], [['s', 'o', 'p'], []],
      'a read of it that fails uses the copy last read whole, so its conversations stay; with nothing kept they drop out');
    eq(ids(at.readAll(tdir, clock + at.STALE_MS + 1, kept)), [], 'and the kept copy goes stale by the time the window wrote into it');
    fs.unlinkSync(file);
    at.readAll(tdir, clock, kept);
    eq(kept.size, 0, 'a window whose file is gone is forgotten');
    fs.writeFileSync(file, good);
  }
  eq(at.itemsOf([{ sourceId: 'claude-code', label: 'Claude Code', conversations: [require(path.join(root, 'src', 'sources.js'))
    .conversation({ sessionId: 'm', title: 'Manager \u{1F6CE}', state: 'prompt', steward: true })] }]).map((it) => [it.title, it.steward]),
  [['Manager \u{1F451}', true]], 'and a window writes the drawn title with steward beside it');

  /* agentPlus.notifications.enabled turned off and on again, with and without a conversation changing in between. */
  {
    const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
      attentionWarmupMs: 0, attentionBatchMs: 10, debounceMs: 10 } });
    const { control } = b;
    const changed = new fake.EventEmitter();
    const listed = [{ sessionId: 'w', title: 'Waits', cwd: '/w', state: 'prompt', activity: 'waiting', running: true }];
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', onDidChangeConversations: changed.event,
      listConversations: async () => listed.map((c) => Object.assign({}, c)) });
    await wait(300);
    const bell = () => {
      const it = control.state.status.find((s) => s.id === 'agentPlus.conversations');
      const m = it && it.shown && /(\d+) conversations? needs? you/.exec(it.text);
      return m ? [Number(m[1]), (it.color || {}).id, it.backgroundColor] : [0, (it && it.color || {}).id, it && it.backgroundColor];
    };
    const turn = async (on) => { control.state.config['agentPlus.notifications.enabled'] = on; control.changeConfig(['agentPlus.notifications.enabled']); await wait(300); };
    const seen = [bell()];
    await turn(false);
    seen.push(bell());
    await turn(true);
    seen.push(bell());
    await turn(false);
    listed.push({ sessionId: 'v', title: 'Waits too', cwd: '/w', state: 'prompt', activity: 'waiting', running: true });
    changed.fire();
    await wait(300);
    seen.push(bell());
    await turn(true);
    seen.push(bell());
    const W = undefined;
    eq(seen, [[1, W, undefined], [1, W, undefined], [1, W, undefined], [2, W, undefined], [2, W, undefined]],
      'turning the notifications off leaves the count as it was, and a conversation that starts to wait while they are off is counted');
    b.close();
  }

  /* A window that was killed or crashed never removes its file, and every window reads every file each second. */
  {
    const ddir = path.join(tmp('drop'), 'attention');
    fs.mkdirSync(ddir, { recursive: true });
    const t = Date.now();
    const put = (name, body, mtime) => {
      const f = path.join(ddir, name);
      fs.writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body));
      if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000);
    };
    const report = (stamp, more = {}) => Object.assign({ format: at.FORMAT, at: stamp, items: [], front: [], settled: [] }, more);
    put('live-00000001.json', report(t - 5000, { items: [{ sourceId: 'codex', sessionId: 'x', state: 'prompt', title: 'X' }],
      needs: [{ sourceId: 'codex', sessionId: 'x', title: 'X', dialog: true }], project: 'other' }));
    put('gone-00000002.json', report(t - 2 * 60e3));
    put('dead-00000003.json', report(t - at.DROP_MS - 1000));
    put('junk-00000004.json', 'not a report', t - at.DROP_MS - 1000);
    put('junk-00000005.json', 'not a report');
    const names = () => fs.readdirSync(ddir).sort();
    const all = names();
    at.readAll(ddir, t);
    const plain = names();
    const mk = (windowId, canWrite) => at.createAttention({ dir: ddir, windowId, now: () => t, focused: () => false, canWrite,
      settings: () => settings, show: () => {}, warmupMs: 0, batchMs: 10 });
    const ro = mk('ro-00000006', () => false);
    ro.refresh();
    const restricted = names();
    const rw = mk('rw-00000007', () => true);
    rw.refresh();
    eq([plain, restricted, names(), rw.waiting().map((it) => it.sessionId), rw.elsewhere().rows.map((r) => [r.sessionId, r.project])],
      [all, all, ['gone-00000002.json', 'junk-00000005.json', 'live-00000001.json'], ['x'], [['x', 'other']]],
      'a window that may write removes the files last written DROP_MS ago or more, judging one it cannot read by its modification time, '
        + 'and keeps the newer ones; what the live windows report and count reads as before');
    ro.dispose(); rw.dispose();
  }
};
