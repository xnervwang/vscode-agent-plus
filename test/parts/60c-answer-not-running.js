// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * An answer to a conversation that is not running (src/answer-view.js, src/views.js answerStopped, src/window-open.js
 * prepareElsewhere): the box takes it, and Send opens the conversation first. This window opens it when its session list
 * has it; otherwise the window that shows it or can open it takes a request, opens it and says when it can take a
 * message. The answer then goes as any other, with the text in the box as it was typed. When no window opens it, or it
 * cannot take a message in time, the draft stays and the view says why.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

/* The Answer view's page script against a stand-in document (as in 60b-answer-drafts.js). */
function runPage(html) {
  const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
  const make = () => ({
    children: [], style: {}, className: '', listeners: {}, value: '', disabled: false, open: false, own: '', placeholder: '',
    get textContent() { return this.own + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this.own = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    setAttribute() {},
    focus() {},
  });
  const els = {};
  for (const m of html.matchAll(/id="([\w-]+)"/g)) els[m[1]] = make();
  els.text.placeholder = 'Your answer.';
  const document = { getElementById: (id) => els[id], createElement: make, createTextNode: (t) => Object.assign(make(), { own: String(t) }) };
  const heard = [], sent = [];
  const window = { addEventListener: (type, fn) => heard.push(fn) };
  new Function('acquireVsCodeApi', 'document', 'window', 'Intl', script)(() => ({ postMessage: (m) => sent.push(m) }), document, window, Intl);
  const fire = (el, type) => (el.listeners[type] || []).forEach((fn) => fn({ preventDefault() {} }));
  return { els, sent, post: (data) => heard.forEach((fn) => fn({ data })), fire };
}

module.exports = async ({ eq, tmp, root, wait }) => {
  const wo = require(path.join(root, 'src', 'window-open.js'));
  const answers = require(path.join(root, 'src', 'answers.js'));
  const until = async (fn, ms = 5000) => { for (let t = 0; t < ms && !fn(); t += 20) await wait(20); return fn(); };

  /* ── The request between windows ── */
  {
    const dir = path.join(tmp('shared-prepare'), 'open');
    const make = (name, opts) => wo.createWindowOpen(Object.assign({ dir, windowId: `${name}-00000000`, waitMs: 300, every: 10, readyMs: 400,
      here: () => false, reveal: async () => false, front: () => { throw new Error('a window opening a conversation for an answer stays behind'); } }, opts));
    const asked = [];
    const asker = make('a', {});
    const taker = make('b', { canPrepare: (s, id) => ['ready', 'slow', 'hung'].includes(id),
      prepare: async (s, id, row) => {
        asked.push([s, id, row]);
        if (id === 'hung') return new Promise(() => {});
        await new Promise((r) => setTimeout(r, 50));
        return id === 'ready' ? { ready: true, reason: '' } : { ready: false, reason: 'it opened but could not take messages in time' };
      } });
    const showing = make('c', { here: (s, id) => id === 'ready' });
    const pump = setInterval(() => { taker.take(); showing.take(); }, 10);
    try {
      const ready = await asker.prepareElsewhere({ sourceId: 'codex', sessionId: 'ready', title: 'T', cwd: '/w' });
      eq([ready, asked], [{ taken: true, ready: true, reason: '', opened: true, shown: false }, [['codex', 'ready', { title: 'T', cwd: '/w' }]]],
        'the window that can open the conversation takes the request, opens it, and says once it can take a message; a window that only shows conversations to bring to the front leaves it');
      eq(await asker.prepareElsewhere({ sourceId: 'codex', sessionId: 'slow' }), { taken: true, ready: false, reason: 'it opened but could not take messages in time', opened: false, shown: false },
        'when it cannot take a message, the reason comes back to the asking window');
      eq(await asker.prepareElsewhere({ sourceId: 'codex', sessionId: 'nobody' }), { taken: false }, 'when no window takes the request in time, the asking window is told so');
      eq(fs.readdirSync(dir).filter((n) => n.endsWith('.json')), [], 'and it is withdrawn, so no window takes it afterwards');
      const hung = await asker.prepareElsewhere({ sourceId: 'codex', sessionId: 'hung' });
      eq([hung.taken, hung.ready, /did not answer within 5 seconds/.test(hung.reason)], [true, false, true],
        'the asking window stops waiting for a window that took the request and wrote nothing once that window\'s time to open the conversation is up');
      const opened = [];
      const front = make('d', { here: (s, id) => id === 'shown', reveal: async (s, id) => { opened.push(id); return true; }, front: () => {} });
      const plain = asker.open({ sourceId: 'codex', sessionId: 'shown' });
      for (let i = 0; i < 20 && !opened.length; i++) { await front.take(); await wait(10); }
      eq([await plain, opened], ['there', ['shown']], 'a plain request to bring a conversation to the front is not taken as one for an answer');
    } finally { clearInterval(pump); }
  }

  /* ── Through the views ── */
  const ws = tmp('ws-stopped'), plans = tmp('plans-stopped');
  let views = null;
  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, attentionMs: 20, openWaitMs: 200,
    answerReadyMs: 1000, answerReadyEvery: 20, debounceMs: 10 }, views: (h, o) => (views = require(path.join(root, 'src', 'views.js')).create(h, o)) });
  const { vscode, control } = b;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  const ask = (id, question) => fs.writeFileSync(path.join(plans, id + '.json'), JSON.stringify({ nodes: [{ title: 'Merge', state: 'waiting', waitingOn: 'user', question }] }));
  const stopped = { cwd: ws, state: 'idle', activity: 'stopped', running: false, lastActiveAt: Date.now() - 60e3 };
  /* 'here' and 'slow' are in this window's session list; 'there', 'gone' and 'listed' are not. 'slow' opens but never
     takes a message. */
  const ids = ['here', 'slow', 'there', 'gone', 'listed', 'taken'];
  for (const id of ids) ask(id, `Merge ${id}?`);
  const inList = ['here', 'slow', 'taken', 'left', 'later', 'kept', 'older'];
  const opened = new Set(), calls = [], typed = [];
  const changed = new vscode.EventEmitter();
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['sessions'], planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
    listConversations: async () => ids.map((id) => Object.assign({ sessionId: id, title: `Task ${id}` }, stopped, opened.has(id) ? { running: true } : {})),
    onDidChangeConversations: changed.event,
    listSessions: async () => ({ sessions: inList.map((id) => Object.assign({ sessionId: id, title: `Task ${id}`, createdAt: Date.now() - 7200e3 }, stopped)), cursor: null }),
    onDidChangeSessions: changed.event,
    sessionActions: { open: ['tab'], create: [], rename: false, delete: false, own: [] },
    runSessionAction: async (action, sessionIds, args) => {
      calls.push([action, sessionIds, args]);
      for (const id of sessionIds) if (id !== 'slow') setTimeout(() => opened.add(id), 60);
      return { results: sessionIds.map((id) => ({ sessionId: id, outcome: 'done' })) };
    },
    canDeliver: (id) => opened.has(id),
    deliverAnswer: async (id, text) => { typed.push([id, text]); return { outcome: 'submitted' }; } });
  const view = control.state.webviews['agentPlus.answer'];
  const posted = [];
  view.resolveWebviewView({ webview: { options: {}, html: '', postMessage: (m) => posted.push(m), onDidReceiveMessage: () => {} }, onDidDispose() {} });
  const shown = () => posted.filter((m) => m.type === 'show').pop();
  await until(() => views && inList.every((id) => views.sessionList.has('codex', id)));
  const conv = control.state.views['agentPlus.conversations'].provider;
  const questionOf = async (id) => {
    await until(() => conv.getChildren().some((e) => e.c && e.c.sessionId === id) || conv.getChildren().some((e) => (conv.getChildren(e) || []).some((x) => x.c && x.c.sessionId === id)));
    const all = conv.getChildren().flatMap((e) => (e.c ? [e] : conv.getChildren(e) || []));
    const row = all.find((e) => e.c && e.c.sessionId === id);
    return conv.getTreeItem(conv.getChildren(row)[0]).command.arguments[0];
  };
  const answer = async (id, text) => {
    const q = await questionOf(id);
    await control.state.handlers['agentPlus.answerQuestion'](q);
    const key = view.current.key;
    view.receive({ type: 'draft', key, text });
    view.receive({ type: 'send', key, text });
    return { q, key };
  };
  const done = (key) => until(() => { const s = view.states.get(key); return !!s && !['opening', 'waiting'].includes(s.kind); }, 8000);

  /* This window is the conversation's project window. */
  {
    const before = posted.length;
    const q = await questionOf('here');
    await control.state.handlers['agentPlus.answerQuestion'](q);
    const first = shown();
    const text = 'Yes, merge it.\n  Keep the tag as it is.';
    const key = view.current.key;
    view.receive({ type: 'draft', key, text });
    view.receive({ type: 'send', key, text });
    const opening = { kind: view.states.get(key).kind, busy: shown().busy, status: shown().status };
    view.receive({ type: 'send', key, text });
    await done(key);
    eq([posted.length > before, q.running, first.running, first.can, first.notRunning],
      [true, false, false, true, 'Not running. Send opens the conversation first, then sends the answer.'],
      'a question whose conversation is not running can be answered, and the view says that Send opens the conversation first');
    eq(opening, { kind: 'opening', busy: true, status: 'Opening the conversation. The answer goes once the conversation can take messages...' },
      'while it opens, the view says so and Send is not available, so a second click sends nothing');
    eq([calls.filter((c) => c[1].includes('here')), typed.filter((t) => t[0] === 'here').map((t) => t[1]), view.states.get(key).kind, view.drafts.get(key)],
      [[['open', ['here'], { where: 'tab' }]], [answers.message('1', 'Merge here?', text)], 'submitted', ''],
      'its session list opens it here as a click on its row would, and once it can take a message the answer goes; the draft is cleared');
    eq(answers.message('1', 'Merge here?', text).endsWith('\n' + text), true, 'the message ends with the box\'s text, its lines kept');
  }

  /* It opens and never takes a message. */
  {
    control.state.clipboard = '';
    const text = 'Not before Friday.';
    const { key } = await answer('slow', text);
    await done(key);
    const st = view.states.get(key);
    eq([st.kind, st.reason, view.drafts.get(key), typed.some((t) => t[0] === 'slow'), control.state.clipboard],
      ['notReceived', 'it opened but could not take messages within 1 seconds; send the answer again once it has loaded', text, false, answers.message('1', 'Merge slow?', text)],
      'one that opens but cannot take a message in time is not sent; the view says so, the draft stays and the answer is on the clipboard');
    eq(shown().status, 'Not sent: it opened but could not take messages within 1 seconds; send the answer again once it has loaded. Copied to the clipboard.',
      'in those words');
  }

  /* No window has its project open. */
  {
    control.state.clipboard = '';
    const text = 'Use the old schema.';
    const { key } = await answer('gone', text);
    await done(key);
    const st = view.states.get(key);
    eq([st.kind, st.reason, view.drafts.get(key), control.state.clipboard, calls.some((c) => c[1].includes('gone'))],
      ['notReceived', 'no VS Code window on this machine has its project open; open the folder it was started in, then send the answer again', text,
        answers.message('1', 'Merge gone?', text), false],
      'when no window has its project open, it is not sent and the view says why; the draft stays');
  }

  /* Another window's session list has it, but that window does not answer. */
  {
    const dir = path.join(b.home, 'session-list', 'windows');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${process.ppid}.json`);
    fs.writeFileSync(file, JSON.stringify({ format: 1, at: Date.now(), project: 'other-key', label: 'billing-service', keys: [['codex', 'listed']] }));
    const { key } = await answer('listed', 'Ship it.');
    await done(key);
    eq(view.states.get(key).reason, 'the VS Code window of "billing-service" lists it but did not answer; it may run an older Agent Plus, so reload that window and send the answer again',
      'when another window\'s session list has it and that window did not take the request, the view names that project');
    fs.unlinkSync(file);
  }

  /* Another window opens it, and the answer goes to that window. */
  {
    let ready = false;
    const theirs = [];
    const other = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'other-00000000', waitMs: 200, every: 10, here: () => false,
      reveal: async () => false, canPrepare: (s, id) => id === 'there',
      prepare: async () => { await wait(50); ready = true; return { ready: true, reason: '' }; } });
    const via = answers.throughSources((id) => (id === 'codex' ? { canDeliver: (sid) => ready && sid === 'there',
      deliverAnswer: async (sid, text) => { theirs.push(text); return { outcome: 'submitted' }; } } : null));
    const courier = new answers.Courier({ dir: path.join(b.home, 'answers'), canShow: via.canShow, hand: via.hand, finish: () => {} });
    const t = setInterval(() => { other.take(); courier.pump(); }, 10);
    try {
      const text = 'Rebase first.';
      const { key } = await answer('there', text);
      await done(key);
      eq([view.states.get(key).kind, theirs, calls.some((c) => c[1].includes('there')), typed.some((x) => x[0] === 'there'), view.drafts.get(key)],
        ['submitted', [answers.message('1', 'Merge there?', text)], false, false, ''],
        'the window that took the request gets the answer once the conversation there can take it; this window opens nothing');
    } finally { clearInterval(t); courier.dispose(); other.dispose(); }
  }

  /* This window takes another window's request for a conversation its session list has. */
  {
    const asker = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'asker-00000000', waitMs: 300, every: 10, readyMs: 2000,
      here: () => false, reveal: async () => false });
    const r = await asker.prepareElsewhere({ sourceId: 'codex', sessionId: 'taken', title: 'Task taken', cwd: ws });
    eq([r, calls.filter((c) => c[1].includes('taken'))], [{ taken: true, ready: true, reason: '', opened: true, shown: false }, [['open', ['taken'], { where: 'tab' }]]],
      'a request from another window for a conversation in this window\'s session list is taken here: opened as its row would be, and answered once it can take a message');
    asker.dispose();
  }

  /* This window's page of the source has not reported in for NO_PAGE_MS, as with an extension host left running after
     its computer slept while a new window took over. The new window writes its own session list and window entry. */
  {
    const windows = require(path.join(root, 'src', 'session-windows.js'));
    const entry = (pid, pageAt) => {
      const f = path.join(plans, windows.WINDOWS_DIR, `${pid}.json`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify(Object.assign({ pid, at: Date.now(), name: 'w', sessions: [] }, pageAt === undefined ? {} : { pageAt })));
      return f;
    };
    const lists = (id) => {
      const f = path.join(b.home, 'session-list', 'windows', `${process.ppid}.json`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ format: 1, at: Date.now(), project: 'reloaded-key', label: 'reloaded', keys: [['codex', id]] }));
      return f;
    };
    const silent = Date.now() - windows.NO_PAGE_MS - 60000;
    const own = entry(process.pid, silent);
    /* This window reads its own entry again at most every 2 seconds. */
    await wait(2100);
    const asker = wo.createWindowOpen({ dir: path.join(b.home, 'open'), windowId: 'asker-00000000', waitMs: 300, every: 10, readyMs: 2000,
      here: () => false, reveal: async () => false });
    const opens = (id) => calls.filter((c) => c[1].includes(id));
    const ask = (id) => asker.prepareElsewhere({ sourceId: 'codex', sessionId: id, title: `Task ${id}`, cwd: ws });
    const theirs = entry(process.ppid);
    const listing = lists('left');
    const left = await ask('left');
    entry(process.ppid, Date.now());
    lists('later');
    const later = await ask('later');
    eq([left, opens('left'), later, opens('later')], [{ taken: false }, [], { taken: false }, []],
      'it leaves another window\'s request for an answer, and opens nothing, when a window that lists the conversation has an entry with no pageAt or a later one');
    fs.unlinkSync(listing);
    fs.unlinkSync(theirs);
    const kept = await ask('kept');
    eq([kept, opens('kept')], [{ taken: true, ready: true, reason: '', opened: true, shown: false }, [['open', ['kept'], { where: 'tab' }]]],
      'when no other window lists the conversation, this window takes the request and opens it');
    entry(process.ppid, silent - 60000);
    lists('older');
    const older = await ask('older');
    eq([older, opens('older')], [{ taken: true, ready: true, reason: '', opened: true, shown: false }, [['open', ['older'], { where: 'tab' }]]],
      'and it takes one listed only by a window whose page last reported in before its own did');
    for (const f of [own, theirs, listing]) { try { fs.unlinkSync(f); } catch (_) { /* removed above */ } }
    asker.dispose();
  }

  /* The page: a box that takes an answer while the conversation is not running, and none once the row stopped asking. */
  {
    const page = runPage(view.html());
    const msg = { type: 'show', key: 'k', running: false, can: true, busy: false, conversation: 'Task', row: 'Row 1', question: 'Merge it?', note: '', detail: '',
      draft: '', suggested: '', suggestedBy: '', notRunning: 'Not running. Send opens the conversation first, then sends the answer.', status: '', failed: false };
    page.post(msg);
    const idle = { box: page.els.text.disabled, send: page.els.send.disabled, status: page.els.status.textContent, placeholder: page.els.text.placeholder };
    page.els.text.value = 'Yes.';
    page.fire(page.els.text, 'input');
    const typedIn = page.els.send.disabled;
    page.fire(page.els.send, 'click');
    page.post(Object.assign({}, msg, { status: 'Not sent: no window. Copied to the clipboard.', failed: true }));
    const failed = page.els.status.textContent;
    page.post(Object.assign({}, msg, { key: 'k2', can: false, notRunning: 'This row is no longer asking this.' }));
    eq([idle, typedIn, page.sent.filter((m) => m.type === 'send').pop(), failed, page.els.text.disabled, page.els.send.disabled, page.els.status.textContent],
      [{ box: false, send: true, status: 'Not running. Send opens the conversation first, then sends the answer.', placeholder: 'Your answer.' }, false,
        { type: 'send', key: 'k', text: 'Yes.' }, 'Not sent: no window. Copied to the clipboard.', true, true, 'This row is no longer asking this.'],
      'the page takes an answer while the conversation is not running and says Send opens it first, shows how the last answer went in place of that, and takes none once the row stopped asking');
  }
  b.close();
};
