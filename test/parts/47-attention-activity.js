// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * When a conversation is announced (src/attention.js), read from its activity and whether it has a reply not seen: on
 * starting to wait for the user, and on stopping with such a reply once it has stayed stopped for the stable period
 * after working. A reply not seen turning up alone is not announced. The status bar counts the waiting ones and the
 * stopped ones with a reply not seen. A window of an older version, which writes only `state`, is still read.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const at = require(path.join(root, 'src', 'attention.js'));
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  let clock = 5000000;
  const settings = { enabled: true, finished: true, waiting: true };
  const conv = (id, activity, unseen = false, title = id) => ({ sessionId: id, state: 'idle', activity, unseen, title, cwd: '/w', running: true });
  const lists = (...cs) => [{ sourceId: 'claude-code', label: 'Claude Code', conversations: cs }];
  const win = (dir, name, { focused = true, stableMs } = {}) => {
    const w = { shown: [], painted: [] };
    w.att = at.createAttention({ dir, windowId: `${name}-00000000`, now: () => clock, focused: () => focused, settings: () => settings,
      warmupMs: 0, batchMs: 10, ...(stableMs === undefined ? {} : { stableMs }),
      show: (text) => { w.shown.push({ text }); },
      paint: (items) => { w.painted = items.map((it) => `${it.sessionId}:${it.kind}`).sort(); } });
    w.texts = () => w.shown.map((n) => n.text);
    w.step = async (...cs) => { w.att.publish(lists(...cs)); w.att.refresh(); await settle(); w.att.refresh(); };
    return w;
  };

  eq(at.STABLE_MS, 5000, 'the stable period is 5 seconds unless the caller gives another');

  const dir = path.join(tmp('shared'), 'attention');
  const w = win(dir, 'a');
  await w.step(conv('x', 'working'), conv('y', 'working'));
  eq([w.texts(), w.painted], [[], []], 'conversations at work are neither announced nor counted');

  await w.step(conv('x', 'waiting', false, 'Fix the build'), conv('y', 'working'));
  eq([w.texts(), w.painted], [['"Fix the build" is waiting for you.'], ['x:waiting']],
    'one that starts to wait for the user is announced and counted');

  await w.step(conv('x', 'working'), conv('y', 'stopped', true, 'Write the docs'));
  eq([w.shown.length, w.painted], [1, ['y:finished']], 'one that stops with an unread reply is counted at once but not announced yet');
  clock += 4999;
  await w.step(conv('x', 'working'), conv('y', 'stopped', true, 'Write the docs'));
  eq(w.shown.length, 1, 'not before the stable period is over');
  clock += 1;
  await w.step(conv('x', 'working'), conv('y', 'stopped', true, 'Write the docs'));
  eq(w.texts().slice(1), ['"Write the docs" finished.'], 'and announced once it has stayed stopped for the stable period');
  clock += 60000;
  await w.step(conv('x', 'working'), conv('y', 'stopped', true, 'Write the docs'));
  eq(w.shown.length, 2, 'staying stopped does not announce it again');

  await w.step(conv('x', 'stopped', true, 'Fix the build'), conv('y', 'working', true));
  eq([w.shown.length, w.painted], [2, ['x:finished']], 'one that starts working again is not counted, even while its reply is still unread');
  clock += 2000;
  await w.step(conv('x', 'working', true), conv('y', 'working', true));
  clock += 10000;
  await w.step(conv('x', 'working', true), conv('y', 'working', true));
  eq([w.shown.length, w.painted], [2, []], 'one that starts working again within the stable period is not announced');

  await w.step(conv('x', 'background'), conv('y', 'working', true));
  clock += 6000;
  await w.step(conv('x', 'stopped', true, 'Fix the build'), conv('y', 'working', true));
  clock += 5000;
  await w.step(conv('x', 'stopped', true, 'Fix the build'), conv('y', 'working', true));
  eq(w.texts().slice(2), ['"Fix the build" finished.'], 'a conversation whose background work ends with a reply not seen is announced too');
  {
    const replied = (id, activity, unseen, title, ago) => Object.assign(conv(id, activity, unseen, title), { lastActiveAt: clock - ago });
    /* The replies have to be after the epoch, so the clock goes forward first. */
    clock += 4 * 3600e3;
    const bw = win(path.join(tmp('late-background'), 'attention'), 'b');
    const ends = async (id, title, ago) => {
      await bw.step(replied(id, 'background', false, title, ago));
      clock += 6000;
      await bw.step(replied(id, 'stopped', true, title, ago + 6000));
      clock += 5000;
      await bw.step(replied(id, 'stopped', true, title, ago + 11000));
    };
    await ends('old', 'Nightly import', 3 * 3600e3);
    eq([bw.texts(), bw.painted], [[], ['old:finished']],
      'background work that ends hours after the reply, with no turn since, leaves the reply counted but not announced');
    await ends('new', 'Quick lint', 60000);
    eq(bw.texts(), ['"Quick lint" finished.'], 'one that ends a minute after its reply is announced');
  }

  /* A turn a timer started, and not the user or a supervisor writing for them: its unread reply is counted but not
     announced, here or in another window that reads this window's file; the next turn the user starts is announced as
     before. */
  {
    const timed = (id, activity, unseen, title) => Object.assign(conv(id, activity, unseen, title), { lastTurnByUser: false });
    const td = path.join(tmp('timer'), 'attention');
    const tw = win(td, 't');
    const stops = async (make) => {
      await tw.step(make('n', 'working'));
      await tw.step(make('n', 'stopped', true, 'Nightly check'));
      clock += 5000;
      await tw.step(make('n', 'stopped', true, 'Nightly check'));
    };
    await stops(timed);
    let file = null;
    try { file = JSON.parse(fs.readFileSync(path.join(td, 't-00000000.json'), 'utf8')); } catch (_) { file = null; }
    const item = file && file.items.find((x) => x.sessionId === 'n');
    const read = at.readAll(td, clock).merged.get(at.keyOf('claude-code', 'n'));
    eq([tw.texts(), tw.painted, item && item.lastTurnByUser, read && read.lastTurnByUser, read && read.kind],
      [[], ['n:finished'], false, false, 'finished'],
      'the reply of a turn a timer started is counted but not announced, and the window\'s file marks that turn as not the user\'s');
    await stops(conv);
    eq(tw.texts(), ['"Nightly check" finished.'], 'the next turn, which the user started, is announced');
    await tw.step(timed('n', 'working'));
    await tw.step(timed('n', 'waiting', false, 'Nightly check'));
    eq(tw.texts().slice(1), ['"Nightly check" is waiting for you.'], 'a timer\'s turn that stops to wait for the user is announced as waiting');
    await tw.step(conv('n', 'background'));
    await tw.step(conv('n', 'working', true));
    await tw.step(conv('n', 'stopped', true, 'Nightly check'));
    clock += 5000;
    await tw.step(conv('n', 'stopped', true, 'Nightly check'));
    eq(tw.texts().slice(2), ['"Nightly check" finished.'],
      'a turn started when the conversation\'s own background work ends is announced');
  }

  /* The user's turn stops with an unread reply, and before the stable period is over a turn that is not the user's
     begins. */
  {
    const timed = (id, activity, unseen, title) => Object.assign(conv(id, activity, unseen, title), { lastTurnByUser: false });
    const run = async (steps) => {
      const w = win(path.join(tmp('owed'), 'attention'), 'w');
      for (const [make, activity, unseen, wait] of steps) { await w.step(make('o', activity, unseen, 'Queued behind')); clock += wait; }
      clock += 5000;
      await w.step(steps[steps.length - 1][0]('o', 'stopped', true, 'Queued behind'));
      const out = w.texts();
      w.att.dispose();
      return out;
    };
    eq(await run([[conv, 'working', false, 1000], [conv, 'stopped', true, 1000], [timed, 'working', true, 20000], [timed, 'stopped', true, 0]]),
      ['"Queued behind" finished.'],
      'when the user\'s turn stops and a timer\'s turn follows at once, the user\'s reply is announced when the timer\'s turn ends');
    eq(await run([[timed, 'working', false, 1000], [timed, 'stopped', true, 1000], [timed, 'working', true, 20000], [timed, 'stopped', true, 0]]), [],
      'two turns a timer started, one after the other, are not announced');
    eq(await run([[conv, 'working', false, 1000], [conv, 'stopped', true, 1000], [conv, 'stopped', false, 1000], [timed, 'working', false, 20000],
      [timed, 'stopped', true, 0]]), [],
    'if the user reads the reply before a timer\'s turn begins, the end of the timer\'s turn is not announced');
  }

  /* Two windows report one conversation, one of them from a source that does not write lastTurnByUser. A report without
     it is no evidence that the turn was the user's. */
  {
    const timed = (id, activity, unseen, title, active) => Object.assign(conv(id, activity, unseen, title), { lastTurnByUser: false, lastActiveAt: active });
    const plain = (id, activity, unseen, title, active) => Object.assign(conv(id, activity, unseen, title), { lastActiveAt: active });
    const run = async (first, second) => {
      const md = path.join(tmp('turn-merge'), 'attention');
      const mk = (name, focused) => {
        const w = { shown: [] };
        w.att = at.createAttention({ dir: md, windowId: `${name}-00000000`, now: () => clock, focused: () => focused, settings: () => settings,
          warmupMs: 0, batchMs: 10, show: (text) => { w.shown.push(text); } });
        return w;
      };
      const a = mk('ma', false), b = mk('mb', false), f = mk('mf', true);
      const round = async (ca, cb) => {
        a.att.publish(lists(ca)); b.att.publish(lists(cb));
        f.att.refresh(); await settle(); f.att.refresh();
      };
      const t0 = clock;
      await round(first('m', 'working', false, 'Woken', t0), second('m', 'working', false, 'Woken', t0));
      clock += 1000;
      await round(first('m', 'stopped', true, 'Woken', clock), second('m', 'stopped', true, 'Woken', clock));
      clock += 5000;
      await round(first('m', 'stopped', true, 'Woken', clock - 5000), second('m', 'stopped', true, 'Woken', clock - 5000));
      const out = f.shown.slice();
      for (const w of [a, b, f]) w.att.dispose();
      return out;
    };
    eq([await run(timed, plain), await run(plain, timed)], [[], []],
      'when one window says a turn was not the user\'s and another window\'s report does not say, the reply is not announced, whichever file is read first');
    const stale = (id, activity, unseen, title, active) => timed(id, activity, unseen, title, active - 60000);
    eq([await run(stale, plain), await run(plain, stale)], [['"Woken" finished.'], ['"Woken" finished.']],
      'when the report that says the turn was not the user\'s has the older last activity, it describes an earlier turn, and the reply is announced');
  }

  {
    const rd = path.join(tmp('reload'), 'attention');
    const before = at.createAttention({ dir: rd, windowId: 'ro-00000000', now: () => clock, focused: () => false, settings: () => settings,
      warmupMs: 0, batchMs: 10, show: () => {} });
    before.publish(lists(conv('r', 'waiting', false, 'Asked before the reload')));
    const shown = [];
    const after = at.createAttention({ dir: rd, windowId: 'rn-00000000', now: () => clock, focused: () => true, settings: () => settings,
      warmupMs: 1000, batchMs: 10, show: (text) => { shown.push(text); } });
    after.refresh(); await settle(); after.refresh();
    clock += 2000;
    before.publish(lists(conv('r', 'waiting', false, 'Asked before the reload')));
    after.refresh(); await settle(); after.refresh();
    const settled = shown.slice();
    before.publish(lists(conv('r', 'working')));
    after.refresh(); await settle();
    clock += at.REMEMBER_MS;
    before.publish(lists(conv('r', 'waiting', false, 'Asked again')));
    after.refresh(); await settle(); after.refresh();
    eq([settled, shown.slice(settled.length)], [[], ['"Asked again" is waiting for you.']],
      'a wait already there when a window starts, as after a reload, stays unannounced after the window\'s first seconds; the next wait is announced');
    before.dispose(); after.dispose();
  }

  const quiet = win(path.join(tmp('envelope'), 'attention'), 'e');
  await quiet.step(conv('p', 'working'), conv('q', 'working'));
  await quiet.step(conv('p', 'working'));
  await quiet.step(conv('p', 'working'), conv('q', 'stopped', true, 'Read it later'));
  clock += 6000;
  await quiet.step(conv('p', 'working'), conv('q', 'stopped', true, 'Read it later'));
  eq([quiet.shown.length, quiet.painted], [0, ['q:finished']],
    'a reply not seen turning up on a conversation that had already stopped is not announced, and is counted');

  /* When a turn starts and ends between two reads, no read shows it working; a lastActiveAt newer than anything read
     before shows that it ran. */
  const short = win(path.join(tmp('short-turn'), 'attention'), 'h');
  const quick = (active, unseen = true) => Object.assign(conv('r', 'stopped', unseen, 'Quick one'), { lastActiveAt: active });
  const before = Object.assign(conv('b', 'stopped', true, 'From before'), { lastActiveAt: clock - 60000 });
  await short.step(conv('p', 'working'), before);
  clock += 1000;
  const first = clock;
  await short.step(conv('p', 'working'), before, quick(first));
  clock += 6000;
  await short.step(conv('p', 'working'), before, quick(first));
  eq([short.texts(), short.painted], [['"Quick one" finished.'], ['b:finished', 'r:finished']],
    'a conversation that turns up stopped with an unread reply newer than this window\'s start is announced after the stable period; '
    + 'one whose reply came before the window started is counted only');
  await short.step(conv('p', 'working'), before);
  clock += 1000;
  await short.step(conv('p', 'working'), before, quick(first));
  clock += 6000;
  await short.step(conv('p', 'working'), before, quick(first));
  eq(short.shown.length, 1, 'read, and then marked unread again with nothing newer, it is not announced again');
  await short.step(conv('p', 'working'), before);
  clock += 1000;
  const second = clock;
  await short.step(conv('p', 'working'), before, quick(second));
  clock += 6000;
  await short.step(conv('p', 'working'), before, quick(second));
  eq(short.texts().slice(1), ['"Quick one" finished.'], 'a second short turn, with a newer lastActiveAt, is announced');
  /* A rename makes the conversation active without a reply; lastReplyAt lets the source say whether a reply came. */
  await short.step(conv('p', 'working'), before);
  clock += 1000;
  const renamed = Object.assign(quick(clock), { lastReplyAt: second });
  await short.step(conv('p', 'working'), before, renamed);
  clock += 6000;
  await short.step(conv('p', 'working'), before, Object.assign(quick(clock - 6000), { lastReplyAt: second }));
  eq(short.shown.length, 2, 'renamed and marked unread, a conversation whose lastReplyAt has not moved is not announced');
  /* A conversation read as it stops is left out of the shared file, so its last active time comes from the list. */
  const watched = (activity, unseen, active) => Object.assign(conv('w', activity, unseen, 'Watched'), { lastActiveAt: active });
  await short.step(conv('p', 'working'), before, watched('working', false, clock));
  clock += 1000;
  const ended = clock;
  await short.step(conv('p', 'working'), before, watched('stopped', false, ended));
  clock += 1000;
  await short.step(conv('p', 'working'), before, watched('stopped', true, ended));
  clock += 6000;
  await short.step(conv('p', 'working'), before, watched('stopped', true, ended));
  eq(short.shown.length, 2, 'a turn this window saw end with nothing unseen, marked unread later, is not announced');
  short.att.dispose();

  settings.finished = false;
  const off = win(path.join(tmp('off'), 'attention'), 'o', { stableMs: 100 });
  await off.step(conv('r', 'working'));
  await off.step(conv('r', 'stopped', true));
  clock += 200;
  await off.step(conv('r', 'stopped', true));
  eq([off.shown.length, off.painted], [0, ['r:finished']], 'with finished turns turned off one is not announced, and still counted');
  settings.finished = true;
  eq((await (async () => { const s = win(path.join(tmp('short'), 'attention'), 's', { stableMs: 100 });
    await s.step(conv('r', 'working')); await s.step(conv('r', 'stopped', true)); clock += 100; await s.step(conv('r', 'stopped', true));
    const n = s.shown.length; s.att.dispose(); return n; })()), 1, 'the stable period is an option');

  const own = JSON.parse(fs.readFileSync(path.join(dir, 'a-00000000.json'), 'utf8'));
  eq(own.items.map((it) => [it.sessionId, it.state, it.activity, it.unseen]), [['x', 'idle', 'stopped', true], ['y', 'idle', 'working', true]],
    'the shared file carries each conversation\'s activity and unseen beside its state');
  eq(at.itemsOf(lists(conv('s', 'stopped'), conv('t', 'stopped', true), { sessionId: 'u', state: 'unread', title: 'old', running: true },
    { sessionId: 'v', state: 'prompt', running: true }, { sessionId: 'z', state: 'working', activity: 'waiting', running: false }))
    .map((it) => [it.sessionId, it.activity, it.unseen]), [['v', 'waiting', false], ['t', 'stopped', true], ['u', 'stopped', true]],
  'a stopped conversation with nothing unseen, and one not running, are not written; one with only a state is read from it; waiting ones come first');

  /* A window of an older version: format 1 with only state on its items, prompt and unread. */
  const odir = path.join(tmp('older'), 'attention');
  fs.mkdirSync(odir, { recursive: true });
  const reader = win(odir, 'n');
  const older = (items) => fs.writeFileSync(path.join(odir, 'o1-00000000.json'), JSON.stringify({ format: 1, at: clock, items, front: [] }));
  const item = (id, state, title = id) => ({ sourceId: 'codex', source: 'Codex', sessionId: id, state, title, cwd: '/w' });
  older([]);
  reader.att.refresh();
  older([item('k', 'prompt', 'Old prompt'), item('m', 'unread', 'Old reply')]);
  reader.att.refresh();
  await settle();
  reader.att.refresh();
  eq([reader.painted, reader.texts()], [['k:waiting', 'm:finished'], ['"Old prompt" is waiting for you.']],
    'an older window\'s prompt and unread are read as waiting and as stopped with a reply not seen, and its prompt is announced');
  clock += 5000;
  older([item('k', 'prompt', 'Old prompt'), item('m', 'unread', 'Old reply')]);
  reader.att.refresh();
  await settle();
  reader.att.refresh();
  eq(reader.texts(), ['"Old prompt" is waiting for you.', '"Old reply" finished.'],
    'an unread reply from an older window, which never says a turn was running, is announced once it has stayed for the stable period');
  for (const x of [w, quiet, off, reader]) x.att.dispose();

  /* In a running window: a question put in a plan after the user's last message is written to the shared file as waiting. */
  {
    const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 100000 } });
    const { vscode } = b;
    const ws = tmp('ws'), plans = tmp('plans');
    vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
    const asked = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(path.join(plans, 'q.json'), JSON.stringify({ nodes: [{ title: 'r', state: 'waiting', waitingOn: 'user', question: 'Go?', asked }] }));
    fs.writeFileSync(path.join(plans, 'o.json'), JSON.stringify({ nodes: [{ title: 'r', state: 'waiting', waitingOn: 'user', question: 'Go?', asked }] }));
    fs.writeFileSync(path.join(plans, 'w.json'), JSON.stringify({ nodes: [{ title: 'r', state: 'waiting', waitingOn: 'user', question: 'Go?', asked }] }));
    const listed = [
      { sessionId: 'q', title: 'Asks', cwd: '/elsewhere', state: 'idle', activity: 'stopped', running: true, lastUserAt: Date.now() - 60000 },
      { sessionId: 'o', title: 'Asked before', cwd: '/elsewhere', state: 'idle', activity: 'working', running: true, lastUserAt: Date.now() },
      { sessionId: 'w', title: 'Asks mid-turn', cwd: '/elsewhere', state: 'working', activity: 'working', running: true, lastUserAt: Date.now() - 60000 },
    ];
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
      listConversations: async () => [], listAllConversations: async () => listed });
    await wait(150);
    const files = fs.readdirSync(path.join(b.home, 'attention'));
    const items = files.length === 1 ? JSON.parse(fs.readFileSync(path.join(b.home, 'attention', files[0]), 'utf8')).items : [];
    eq(items.map((it) => [it.sessionId, it.activity]), [['q', 'waiting'], ['o', 'working'], ['w', 'working']],
      'a window reads the plans of the conversations it reports, wherever they are, so a new question counts as waiting in every window '
      + 'once the turn that put it has ended');
    b.close();
  }
};
