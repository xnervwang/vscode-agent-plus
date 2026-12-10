// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Closing and reopening a conversation for another extension (docs/protocol.md, closeConversation and
 * resumeConversation; src/views.js; src/window-open.js closeElsewhere). A close goes to the window that shows the
 * conversation, which reads its source's list, refuses one still at work unless confirmed, and has the source close its
 * tab; a request of kind 'close' carries it to another window, and builds before it leave that request alone. A resume
 * opens a conversation no window shows, here or in the window that can, and sends the text once it can take messages.
 * archive() takes conversations of any agent.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const wo = require(path.join(root, 'src', 'window-open.js'));
  const answers = require(path.join(root, 'src', 'answers.js'));
  const until = async (fn, ms = 5000) => { for (let t = 0; t < ms && !fn(); t += 20) await wait(20); return fn(); };

  /* ── The close request between windows ── */
  {
    const dir = path.join(tmp('shared-close'), 'open');
    const make = (name, opts) => wo.createWindowOpen(Object.assign({ dir, windowId: `${name}-00000000`, waitMs: 300, every: 10, closeMs: 600,
      here: () => false, reveal: async () => false, front: () => {} }, opts));
    const closed = [], revealed = [], prepared = [];
    const asker = make('a', {});
    const taker = make('b', { canClose: (s, id) => ['shown', 'hung', 'throws'].includes(id),
      close: async (s, id, confirmed) => {
        closed.push([s, id, confirmed]);
        if (id === 'hung') return new Promise(() => {});
        if (id === 'throws') throw new Error('the tab would not go');
        return { outcome: 'closed', reason: '' };
      } });
    /* A window that shows every conversation but only brings them to the front, and one that opens any for an answer. */
    const fronting = make('c', { here: () => true, reveal: async (s, id) => { revealed.push(id); return true; } });
    const answering = make('d', { canPrepare: () => true, prepare: async (s, id) => { prepared.push(id); return { ready: true, reason: '' }; } });
    const pump = setInterval(() => { taker.take(); fronting.take(); answering.take(); }, 10);
    try {
      eq([await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'shown', confirmed: true }), closed],
        [{ taken: true, outcome: 'closed', reason: '' }, [['codex', 'shown', true]]],
        'the window that shows the conversation takes the close request, closes it with confirmed as asked, and the outcome comes back');
      await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'shown' });
      eq(closed[1], ['codex', 'shown', false], 'confirmed is false unless the request says true');
      const hung = await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'hung' });
      eq([hung.taken, hung.outcome, /^the window that took it did not answer within \d+ seconds; it may have closed it$/.test(hung.reason)], [true, 'uncertain', true],
        'when the window that took it says nothing in time, the outcome is uncertain, since the tab may have closed');
      eq(await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'throws' }), { taken: true, outcome: 'failed', reason: 'the tab would not go' },
        'a close that throws in the other window comes back failed, with its message');
      eq([revealed, prepared], [[], []], 'a window that only brings conversations to the front, or opens them for answers, never takes a close request');
    } finally { clearInterval(pump); }

    /* No window takes it: the request is withdrawn, and its file is still there to read. */
    const nobody = await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'nobody', confirmed: true });
    const gone = fs.readdirSync(dir).filter((n) => n.endsWith('.gone')).map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')))
      .find((r) => r.sessionId === 'nobody');
    eq([nobody, fs.readdirSync(dir).filter((n) => n.endsWith('.json')), gone && [gone.format, gone.kind, gone.sourceId, gone.confirmed, gone.from]],
      [{ taken: false }, [], [2, 'close', 'codex', true, 'a-00000000']],
      'a close request nobody takes is withdrawn; it has format 2, kind close, the conversation, confirmed and the asking window');
    /* What each earlier build takes: format 1 until answers came, then also format 2 of kind answer. */
    const before = (r) => r.format === 1;
    const since = (r) => r.format === 1 || (r.format === 2 && r.kind === 'answer');
    eq([before(gone), since(gone)], [false, false], 'so no earlier build of Agent Plus takes it, whether it brings conversations to the front only or opens them for answers too');
  }

  /* ── Through the views ── */
  const ws = tmp('ws-close'), plans = tmp('plans-close');
  let views = null;
  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, attentionMs: 20, openWaitMs: 200,
    answerReadyMs: 600, answerReadyEvery: 20, debounceMs: 10, closeWaitMs: 1500, closeAnswerMs: 500, sessionList: { list: { actionMs: 800 } } },
  views: (h, o) => (views = require(path.join(root, 'src', 'views.js')).create(h, o)) });
  const { vscode } = b;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  const at = Date.now() - 60e3;
  const STOPPED = { state: 'idle', activity: 'stopped' };
  const list = new Map([
    ['c-idle', STOPPED], ['c-idle2', STOPPED], ['c-sidebar', STOPPED], ['c-hangs', STOPPED],
    ['c-working', { state: 'working', activity: 'working' }], ['c-working2', { state: 'working', activity: 'working' }],
    ['c-background', { state: 'idle', activity: 'background' }],
    ['c-waiting', { state: 'prompt', activity: 'waiting', waitingFor: { kind: 'permission', tool: 'Bash' } }],
    ['c-stopped', { state: 'working', activity: 'working', running: false }],
    ['r-here', STOPPED], ['r-open', STOPPED], ['r-blank', STOPPED], ['r-text', STOPPED], ['r-slow', STOPPED], ['r-term', STOPPED], ['r-arch', STOPPED],
  ]);
  const shown = new Set(['c-idle', 'c-idle2', 'c-sidebar', 'c-hangs', 'c-working', 'c-working2', 'c-background', 'c-waiting', 'c-stopped', 'r-here']);
  const takes = new Set(), calls = [], typed = [];
  const changed = new vscode.EventEmitter();
  const rows = () => [...list].map(([id, c]) => Object.assign({ sessionId: id, title: `Task ${id}`, cwd: ws, running: true, lastActiveAt: at, createdAt: at - 3600e3 }, c,
    id === 'r-term' ? { elsewhere: [{ kind: 'terminal', label: 'terminal pts/3', running: false }] } : {}));
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['sessions', 'shows'], planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
    listConversations: async () => rows(), onDidChangeConversations: changed.event,
    listSessions: async () => ({ sessions: rows(), cursor: null }), onDidChangeSessions: changed.event,
    shows: (id) => shown.has(id),
    sessionActions: { open: ['tab'], create: [], rename: false, delete: false, close: true, own: [] },
    runSessionAction: async (action, ids, args) => {
      calls.push([action, ids.slice(), args]);
      if (action === 'close' && ids[0] === 'c-hangs') return new Promise(() => {});
      return { results: ids.map((id) => {
        if (action === 'close' && id === 'c-sidebar') return { sessionId: id, outcome: 'refused', reason: 'it is shown in the sidebar here, and only an editor tab can be closed' };
        if (action === 'close') shown.delete(id);
        if (action === 'open') setTimeout(() => { shown.add(id); if (id !== 'r-slow') takes.add(id); }, 60);
        return { sessionId: id, outcome: 'done' };
      }) };
    },
    canDeliver: (id) => takes.has(id),
    deliverAnswer: async (id, text) => { typed.push([id, text]); return { outcome: 'submitted' }; } });
  /* A second agent that cannot close conversations. */
  b.api.registerSource({ protocol: 1, id: 'opencode-plus', label: 'OpenCode', features: ['sessions', 'shows'], planDir: () => plans,
    listConversations: async () => [{ sessionId: 'o-1', title: 'O', cwd: ws, running: true, lastActiveAt: at, ...STOPPED }],
    listSessions: async () => ({ sessions: [{ sessionId: 'o-1', title: 'O', cwd: ws, running: true, lastActiveAt: at, createdAt: at, ...STOPPED }], cursor: null }),
    shows: () => true, sessionActions: { open: ['sidebar'], create: [], rename: false, delete: false, own: [] },
    runSessionAction: async (action, ids) => ({ results: ids.map((x) => ({ sessionId: x, outcome: 'done' })) }) });
  await until(() => views && [...list.keys()].every((id) => views.sessionList.has('codex', id)));
  const close = (sessionId, more) => b.api.closeConversation(Object.assign({ sourceId: 'codex', sessionId }, more));
  const closesOf = (id) => calls.filter((c) => c[0] === 'close' && c[1].includes(id));

  {
    const r = await close('c-idle');
    eq([b.api.features.includes('closeConversation'), r, Object.isFrozen(r), closesOf('c-idle')],
      [true, { outcome: 'closed', reason: '' }, true, [['close', ['c-idle'], {}]]],
      'a conversation this window shows and that is not at work is closed: its source gets runSessionAction(\'close\')');
    const busy = await Promise.all(['c-working', 'c-background', 'c-waiting'].map((id) => close(id)));
    eq([busy, ['c-working', 'c-background', 'c-waiting'].flatMap(closesOf)],
      [[{ outcome: 'busy', reason: 'it is working' }, { outcome: 'busy', reason: 'it is running background work' }, { outcome: 'busy', reason: 'it is waiting for an answer' }], []],
      'one that is working, running background work or waiting for an answer is not closed without confirmed, and the reason says which');
    eq([await close('c-working', { confirmed: true }), closesOf('c-working').length], [{ outcome: 'closed', reason: '' }, 1], 'with confirmed it is closed all the same');
    eq(await close('c-stopped'), { outcome: 'closed', reason: '' }, 'a conversation that is not running counts as at rest, whatever its activity says');
    eq(await close('c-sidebar'), { outcome: 'refused', reason: 'it is shown in the sidebar here, and only an editor tab can be closed' },
      'when the source refuses, as for one shown only in its sidebar, the outcome is refused with its reason');
    eq(await b.api.closeConversation({ sourceId: 'opencode-plus', sessionId: 'o-1' }), { outcome: 'refused', reason: 'OpenCode cannot close conversations from here' },
      'a source whose sessionActions has no close is not asked, and the call is refused');
    eq(await close('r-open'), { outcome: 'notShown', reason: 'no VS Code window on this machine shows it' }, 'one no window shows is notShown');
    eq(await Promise.all([{ sourceId: 'codex' }, null, { sourceId: 'codex', sessionId: ' x' }].map((x) => b.api.closeConversation(x))),
      [0, 1, 2].map(() => ({ outcome: 'refused', reason: 'the target has no usable sourceId and sessionId' })), 'an unusable target is refused');
  }

  /* Another window shows it; and this window takes another window's request. */
  {
    const theirs = [];
    const other = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'other-00000000', waitMs: 200, every: 10, here: () => false,
      reveal: async () => false, canClose: (s, id) => id === 'x-there',
      close: async (s, id, confirmed) => { theirs.push(confirmed); return confirmed ? { outcome: 'closed', reason: '' } : { outcome: 'busy', reason: 'it is working' }; } });
    const t = setInterval(() => other.take(), 10);
    try {
      eq([await close('x-there'), await close('x-there', { confirmed: true }), theirs],
        [{ outcome: 'busy', reason: 'it is working' }, { outcome: 'closed', reason: '' }, [false, true]],
        'a conversation another window shows is closed there, confirmed passed on, and that window\'s outcome comes back');
    } finally { clearInterval(t); other.dispose(); }
    const asker = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'asker-00000000', waitMs: 300, every: 10, closeMs: 3000,
      here: () => false, reveal: async () => false });
    eq([await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'c-idle2' }), await asker.closeElsewhere({ sourceId: 'codex', sessionId: 'c-working2' }),
      closesOf('c-idle2'), closesOf('c-working2')],
    [{ taken: true, outcome: 'closed', reason: '' }, { taken: true, outcome: 'busy', reason: 'it is working' }, [['close', ['c-idle2'], {}]], []],
    'this window takes another window\'s close request for a conversation it shows and answers by the same rules');
    asker.dispose();
  }

  /* resumeConversation() */
  const resume = (sessionId, more) => b.api.resumeConversation(Object.assign({ sourceId: 'codex', sessionId, title: `Task ${sessionId}`, cwd: ws }, more));
  const opensOf = (id) => calls.filter((c) => c[0] === 'open' && c[1].includes(id));
  {
    const here = await resume('r-here', { text: 'Go on.' });
    eq([b.api.features.includes('resumeConversation'), here, Object.isFrozen(here), opensOf('r-here'), typed],
      [true, { outcome: 'alreadyOpen', reason: 'a VS Code window shows it already; send it a message instead', opened: false }, true, [], []],
      'a conversation this window shows is already open: nothing is opened and nothing sent');
    eq([await resume('r-open'), opensOf('r-open'), typed], [{ outcome: 'opened', reason: '', opened: true }, [['open', ['r-open'], { where: 'tab' }]], []],
      'one in this window\'s session list that no window shows is opened here as a click on its row would; with no text that is all');
    eq([await resume('r-blank', { text: '  \n ' }), typed], [{ outcome: 'opened', reason: '', opened: true }, []], 'a text of white space only counts as none');
    const text = 'Carry on with the parser.\nKeep the old tests.';
    eq([await resume('r-text', { text }), opensOf('r-text').length, typed], [{ outcome: 'submitted', reason: '', opened: true }, 1, [['r-text', text]]],
      'with a text, it is opened, and once it can take messages the text goes through deliver(), its outcome the result');
    eq(await resume('r-slow', { text: 'Go on.' }), { outcome: 'notReceived', reason: 'it opened but could not take messages within 1 seconds; send the message again once it has loaded', opened: true },
      'one that opens and cannot take a message in time is opened, and the text is not sent');
    eq([await resume('r-term'), opensOf('r-term')],
      [{ outcome: 'notOpened', reason: 'it could not be opened: it is open in terminal pts/3; close it there first, so that two programs do not write the same conversation', opened: false }, []],
      'one another program has open is not opened, and the reason says where it is open');
    eq(await resume('r-none'), { outcome: 'notOpened', reason: 'no VS Code window on this machine has its project open; open the folder it was started in, then ask again', opened: false },
      'one no window lists is not opened, and the reason says what to open');
    eq(await Promise.all([42, 'x'.repeat(answers.MAX_MESSAGE + 1)].map((x) => resume('r-open', { text: x }))),
      [0, 1].map(() => ({ outcome: 'refused', reason: `the text is not a string of at most ${answers.MAX_MESSAGE} characters`, opened: false })),
      'a text that is not a string, or is too long, is refused before anything opens');
  }

  /* Another window opens it, or shows it already. */
  {
    let ready = false;
    const theirs = [];
    const other = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'other2-00000000', waitMs: 200, every: 10, here: () => false,
      reveal: async () => false, canPrepare: (s, id) => ['x-far', 'x-shown', 'x-old'].includes(id),
      prepare: async (s, id) => {
        await wait(50);
        if (id === 'x-shown') return { ready: true, reason: '', opened: true, shown: true };
        if (id === 'x-old') return { ready: true, reason: '' };
        ready = true;
        return { ready: true, reason: '', opened: true, shown: false };
      } });
    const via = answers.throughSources((id) => (id === 'codex' ? { canDeliver: (sid) => ready && sid === 'x-far',
      deliverAnswer: async (sid, words) => { theirs.push(words); return { outcome: 'submitted' }; } } : null));
    const courier = new answers.Courier({ dir: path.join(b.home, 'answers'), canShow: via.canShow, hand: via.hand, finish: () => {} });
    const t = setInterval(() => { other.take(); courier.pump(); }, 10);
    try {
      eq([await resume('x-far', { text: 'Rebase first.' }), theirs, typed.some((x) => x[0] === 'x-far')],
        [{ outcome: 'submitted', reason: '', opened: true }, ['Rebase first.'], false],
        'the window that can open it takes the request, and the text goes to that window once it can take messages');
      eq([await resume('x-shown', { text: 'Go on.' }), theirs.length], [{ outcome: 'alreadyOpen', reason: 'a VS Code window shows it already; send it a message instead', opened: false }, 1],
        'when the window that took the request already showed it, it is already open, and the text is not sent');
      eq(await resume('x-old'), { outcome: 'opened', reason: '', opened: true }, 'a window of an earlier build that only says it is ready counts as having opened it');
    } finally { clearInterval(t); courier.dispose(); other.dispose(); }
  }

  /* archive() takes conversations of any agent. */
  {
    const r = await b.api.archive({ sourceId: 'codex', sessionIds: ['r-arch'] });
    await until(() => (views.sessionList.row('codex', 'r-arch') || {}).archived === true);
    eq([r, (views.sessionList.row('codex', 'r-arch') || {}).archived], [[{ sessionId: 'r-arch', outcome: 'archived', reason: '' }], true],
      'archive() archives a Codex conversation as it does a Claude Code one');
  }

  /* The source does not answer a close in time. */
  {
    const r = await close('c-hangs');
    eq([r.outcome, /^Codex did not answer within \d+ seconds$/.test(r.reason)], ['uncertain', true], 'a source that does not answer a close in time leaves the outcome uncertain');
  }
  b.close();

  /* Restricted Mode, and no views. */
  {
    const r = boot(root, tmp, { trusted: false });
    eq([await r.api.closeConversation({ sourceId: 'codex', sessionId: 'a' }), await r.api.resumeConversation({ sourceId: 'codex', sessionId: 'a', text: 'Hi.' })],
      [{ outcome: 'refused', reason: 'Agent Plus closes nothing in Restricted Mode' }, { outcome: 'refused', reason: 'Agent Plus opens nothing in Restricted Mode', opened: false }],
      'in Restricted Mode neither closes nor opens anything');
    r.close();
    const n = boot(root, tmp, { views: false });
    eq([await n.api.closeConversation({ sourceId: 'codex', sessionId: 'a' }), await n.api.resumeConversation({ sourceId: 'codex', sessionId: 'a' })],
      [{ outcome: 'refused', reason: 'nothing in this window uses Agent Plus' }, { outcome: 'refused', reason: 'nothing in this window uses Agent Plus', opened: false }],
      'without the views both are refused');
    n.close();
  }
};
