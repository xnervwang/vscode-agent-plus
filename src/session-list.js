// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The session list's host side (docs/protocol.md, Session list). It reads every source that lists 'sessions', page by
 * page; works out which conversations this window shows and which one is in front, and which ones other windows show
 * (src/session-windows.js); keeps what the user does to them in the project's store (src/session-store.js); and hands
 * the page (src/page/session-list-page.js) a plain model built with the rules in src/session-rules.js.
 *
 * It also records what was closed in this window lately, marks a conversation's newest reply seen while it is in
 * front, imports what each source's own list had the first time the list runs for a project, and archives and deletes
 * on its own once an hour in one window of the project at a time.
 *
 * In each group and in Ungrouped, open rows that stay in their 15-minute slot keep their order from one model to the
 * next (sections and placesOf in src/session-rules.js). That order is kept in memory only: a new list, as after a
 * window reload, orders them by their last activity again.
 *
 * A source's list is read again when the source fires onDidChangeSessions, and every RELIST_MS besides. A source
 * whose list could not be read keeps its previous list, and the list says so above its rows; nothing of a source
 * whose list is not complete is archived or deleted on its own.
 *
 * Temporary conversations (docs/protocol.md, Temporary conversations) are kept in the same store and left out of every
 * section. When one is no longer shown in any window and nothing runs in it, its closing time goes into the store,
 * and it is due for deletion agentPlus.temporaryConversations.deleteAfterMinutes later; every refresh asks the
 * sources to delete those past due. The window that closed it tells the user and offers Keep and Delete Now.
 */
const fs = require('fs');
const path = require('path');
const sources = require('./sources');
const rules = require('./session-rules');
const { createStore, projectOf, keyOf, COLORS } = require('./session-store');
const { elsewhere: otherWindows, windowLabel } = require('./session-windows');
const { sharedHome } = require('./files');
const { withoutMarks } = require('./title-marks');
const noticeTime = require('./notice-time');
const supervisorLabel = require('./supervisor-label');
/* How long ago, as Claude Code's own session list writes it: now, then whole minutes, hours, days, months of 30 days
   and years. The same rule as agentPlusKit.age in shared/page/kit.js, which the package does not carry. */
function age(ms, now) {
  const sec = Math.max(0, Math.floor((now - ms) / 1000));
  const m = Math.floor(sec / 60), h = Math.floor(m / 60), d = Math.floor(h / 24), mo = Math.floor(d / 30), y = Math.floor(d / 365);
  return y > 0 ? `${y}y` : mo > 0 ? `${mo}mo` : d > 0 ? `${d}d` : h > 0 ? `${h}h` : m > 0 ? `${m}m` : 'now';
}

const PAGE = 500;
const MAX_SESSIONS = 20000;
const PAGE_MS = 10000;
const ACTION_MS = 60000;
const RELIST_MS = 60000;
/* How long the conversation in front stays there before it counts as seen. */
const SEEN_AFTER_MS = 1500;
const SWEEP_EVERY_MS = 3600e3;
const SWEEP_LOCK_STALE_MS = 15 * 60e3;
const CLOSED_KEY = 'agentPlus.sessions.closed';
const CLOSED_KEEP = 50;
/* { where }: the half of the New bar picked last, 'tab' or 'sidebar'. */
const LAST_NEW_KEY = 'agentPlus.sessions.lastNew';
/* The agent the New bar starts with when none is picked in its menu: the first of these that is registered and can
   start conversations, then any other source that can, in the registry's order. The ids are those Claude Code Plus,
   Codex Plus and OpenCode Agent Plus register. */
const NEW_ORDER = ['claude-code', 'codex', 'opencode-plus'];
const KINDS = ['user', 'background', 'subagent', 'empty'];
/* The theme colour of each title colour, as Claude Code Plus and Codex Plus draw them: VS Code has no chart colour for
   pink or cyan. */
const THEME_COLOR = { red: 'charts.red', blue: 'charts.blue', green: 'charts.green', yellow: 'charts.yellow', purple: 'charts.purple',
  orange: 'charts.orange', pink: 'terminal.ansiBrightMagenta', cyan: 'terminal.ansiCyan' };
const ELSEWHERE_KINDS = ['vscode', 'terminal', 'desktop', 'exec', 'other'];
/* After the list starts, how long a temporary conversation that looks closed waits before its grace period begins:
   restored tabs can take that long to tell which conversation they show. One already past due goes to its source for
   deletion at once. */
const TEMP_SETTLE_MS = 60000;
const TEMP_NEW_MS = 120000;
/* A temporary record whose conversation is missing from its source's complete list is dropped after this long. */
const TEMP_GONE_MS = 3600e3;

/* A member the protocol gates on a feature of another name ('sessionImport' gives importSessions), bound to its source;
   null when the source does not list the feature or has no such method. */
function gated(source, feature, name) {
  if (!sources.supports(source, feature)) return null;
  const fn = sources.get(source, name);
  return typeof fn === 'function' ? (...args) => fn.apply(source, args) : null;
}

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const moment = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) && n > 0 ? n : 0; };
const lines = (v, max, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, max).map((x) => x.slice(0, n)) : []);

/* A Session as the protocol has it, its strings and lists cut to the protocol's limits, or null. */
function sessionOf(raw) {
  const c = sources.conversation(raw);
  if (!c) return null;
  const g = (k) => sources.get(raw, k);
  const kind = KINDS.includes(g('kind')) ? g('kind') : 'user';
  const parent = g('parentId');
  const elsewhere = (Array.isArray(g('elsewhere')) ? g('elsewhere') : []).slice(0, 8).map((e) => ({
    kind: ELSEWHERE_KINDS.includes(sources.get(e, 'kind')) ? sources.get(e, 'kind') : 'other',
    label: str(sources.get(e, 'label'), 80) || 'another program',
    detail: lines(sources.get(e, 'detail'), 6, 200), running: sources.get(e, 'running') === true,
  }));
  const badges = (Array.isArray(g('badges')) ? g('badges') : []).slice(0, 20)
    .map((b) => ({ text: str(sources.get(b, 'text'), 40), tooltip: str(sources.get(b, 'tooltip'), 300), dim: sources.get(b, 'dim') === true }))
    .filter((b) => b.text).slice(0, 2);
  const processes = Number(g('processes'));
  return Object.assign(c, {
    createdAt: moment(g('createdAt')), viewedAt: moment(g('viewedAt')), kind,
    parentId: sources.usableId(parent) && parent !== c.sessionId ? parent : '',
    branch: str(g('branch'), 200), worktree: str(g('worktree'), 100), detail: g('detail') !== false,
    elsewhere, processes: Number.isInteger(processes) && processes > 1 ? Math.min(processes, 99) : 0, badges, agentUnseen: g('unseen') === true,
    actions: (Array.isArray(g('actions')) ? g('actions') : []).filter((a) => typeof a === 'string').slice(0, 20),
    hover: lines(g('hover'), 6, 200),
  });
}

/* What `sessionActions` says a source can do; whatever it does not list is taken as not supported. */
function capsOf(source) {
  let a = sources.get(source, 'sessionActions');
  if (typeof a === 'function') { try { a = a.call(source); } catch (_) { a = null; } }
  const places = (v) => (Array.isArray(v) ? v.filter((p) => p === 'tab' || p === 'sidebar') : []);
  const own = (Array.isArray(sources.get(a, 'own')) ? sources.get(a, 'own') : []).slice(0, 12)
    .map((o) => ({ id: str(sources.get(o, 'id'), 60), title: str(sources.get(o, 'title'), 80) })).filter((o) => o.id && o.title);
  const create = places(sources.get(a, 'create'));
  /* Where it starts temporary conversations (feature 'temporary'): `temporary` when it names the places, else where it
     starts any. */
  const temporary = !sources.supports(source, 'temporary') ? [] : Array.isArray(sources.get(a, 'temporary')) ? places(sources.get(a, 'temporary')).filter((p) => create.includes(p)) : create;
  return { open: places(sources.get(a, 'open')), create, temporary, rename: sources.get(a, 'rename') === true,
    delete: sources.get(a, 'delete') === true, close: sources.get(a, 'close') === true, own };
}

/* For a row whose source is no longer registered. */
const NO_SOURCE = Object.freeze({ caps: { open: [], rename: false, delete: false, close: false }, label: sources.labelOf(null), temp: false });

const settle = (p, ms, fallback) => new Promise((resolve) => {
  let done = false;
  const t = setTimeout(() => { if (!done) { done = true; resolve(fallback); } }, ms);
  Promise.resolve(p).then((v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } }, () => { if (!done) { done = true; clearTimeout(t); resolve(fallback); } });
});

/* The results of an action in the protocol's shape, one per id asked about; an id with no result counts as failed. */
function resultsOf(answer, ids, why) {
  const got = new Map();
  const list = sources.get(answer, 'results');
  for (const r of Array.isArray(list) ? list : []) {
    const id = sources.get(r, 'sessionId'), outcome = sources.get(r, 'outcome');
    if (typeof id !== 'string') continue;
    got.set(id, { sessionId: id, outcome: ['done', 'refused', 'failed'].includes(outcome) ? outcome : 'failed', reason: str(sources.get(r, 'reason'), 300) });
  }
  if (!ids.length) return [...got.values()];
  return ids.map((id) => got.get(id) || { sessionId: id, outcome: 'failed', reason: why || 'the agent did not answer' });
}

/*
 * `host` is { vscode, registry, say, trusted(), settings(), memento, globalMemento,
 * asksOf(sourceId, session, { near }), waits(), open(target), shared(name) }. `asksOf` says how many questions the
 * conversation's plan puts to the user after their last message; `waits` is called once a build and gives a function of
 * (sourceId, sessionId) that answers { waitingFor } while another window reports that conversation waiting for the user,
 * else null; `open` brings another window's conversation forward (src/window-open.js).
 */
function createSessionList(host, { now = Date.now, pageMs = PAGE_MS, actionMs = ACTION_MS, relistMs = RELIST_MS, since = 0, pid = process.pid } = {}) {
  const { vscode, registry, say = () => {} } = host;
  const shared = host.shared || ((name) => path.join(sharedHome(), name));
  const folders = () => (vscode.workspace.workspaceFolders || []).map((f) => { try { return fs.realpathSync(f.uri.fsPath); } catch (_) { return f.uri.fsPath; } });
  const workspaceFile = () => { const f = vscode.workspace.workspaceFile; return f && f.scheme === 'file' ? f.fsPath : ''; };
  let project = projectOf(folders(), workspaceFile());
  let store = createStore({ dir: shared('session-list'), key: project.key, label: project.label, now, log: say, writable: () => !host.trusted || host.trusted() });
  if (since > 0) store.noteSince(since);
  const lists = new Map();
  const listeners = new Set();
  const dueListeners = new Set();
  const dueSig = new Map();
  let look = { here: new Set(), front: '', where: new Map() };
  /* sourceId -> the session id of that source last in front in this window, for its Account & usage part. */
  const lastFront = new Map();
  let rows = new Map();
  /* What build() last found for Needs you: the rows its filter keeps, and the hidden rows it would keep if shown. */
  let needList = Object.freeze([]);
  let quietList = Object.freeze([]);
  /* Built only when asked for, at most once a refresh; a hidden view asks only for the counts. */
  let modelValue = null;
  let countsValue = null;
  let closed = false;
  let timer = null;
  let pendingGroup = null;
  let elsewhereByKey = new Map();
  const queues = new Map();
  let placed = null;
  const lastNew = () => (host.globalMemento && host.globalMemento.get(LAST_NEW_KEY)) || {};
  /* The agent last picked in the New bar's menu, in any window: kept with the half of the bar in LAST_NEW_KEY. */
  let chosenNew = typeof lastNew().agent === 'string' ? lastNew().agent : '';

  const settings = () => Object.assign({ archiveAfterDays: 14, deleteArchived: true, deleteAfterDays: 90, recentlyClosed: 10, hideBackground: true,
    tempMinutes: 10 }, host.settings ? host.settings() : {});
  const entries = () => (registry.entries || []).filter((e) => sources.supports(e.source, 'sessions'));
  const fire = () => { for (const fn of listeners) { try { fn(); } catch (_) { /* a failing listener is ignored */ } } };

  /* ── what this window shows ── */
  /*
   * The conversation in front is the active tab's, unless the source of that tab says another of its conversations is
   * (isFocused) and that one is not in a tab, as Codex Plus does for its sidebar shown after the tab: another tab cannot
   * be in front while this one is the active tab, whatever a source still says. With no conversation tab active, the
   * one a source says is focused.
   */
  /* shows() alone does not tell a sidebar from a tab that sessionForTab could not match, such as one behind
     another tab. */
  const placeOf = (shownIn, id) => {
    if (!shownIn) return '';
    try { const p = shownIn(id); return p === 'sidebar' || p === 'tab' ? p : ''; } catch (_) { return ''; }
  };
  function lookNow() {
    const here = new Set(), where = new Map();
    let front = '', tabFront = null;
    const groups = (vscode.window.tabGroups && vscode.window.tabGroups.all) || [];
    const active = vscode.window.tabGroups && vscode.window.tabGroups.activeTabGroup;
    for (const e of entries()) {
      for (const g of groups) for (const t of g.tabs || []) {
        const id = sources.call(e.source, 'sessionForTab', [t], null);
        if (!sources.usableId(id)) continue;
        const k = keyOf(e.id, id);
        here.add(k); where.set(k, 'tab');
        if (g === active && t.isActive && !front) { front = k; tabFront = { e, id }; }
      }
      const list = lists.get(e.id);
      const shows = sources.optional(e.source, 'shows'), shownIn = sources.optional(e.source, 'shownIn');
      for (const s of (list && list.sessions) || []) {
        const k = keyOf(e.id, s.sessionId);
        if (shows && !here.has(k)) { try { if (shows(s.sessionId) === true) { here.add(k); where.set(k, placeOf(shownIn, s.sessionId)); } } catch (_) { /* not shown */ } }
        if (!front && sources.call(e.source, 'isFocused', [s.sessionId], false) === true) front = k;
      }
    }
    if (tabFront && sources.call(tabFront.e.source, 'isFocused', [tabFront.id], true) === false) {
      const list = lists.get(tabFront.e.id);
      const other = ((list && list.sessions) || []).find((s) => s.sessionId !== tabFront.id && where.get(keyOf(tabFront.e.id, s.sessionId)) !== 'tab'
        && sources.call(tabFront.e.source, 'isFocused', [s.sessionId], false) === true);
      if (other) front = keyOf(tabFront.e.id, other.sessionId);
    }
    return { here, front, where };
  }

  /* Closed here: shown at the last look and not now, at the place it was shown ('' when that was not known, and it then
     reopens where its source opens first); or as a source that reports its closings (onDidCloseSession) says. */
  function remember(all, whereOf) {
    /* A temporary conversation is not listed under Recently closed, nor reopened from there. */
    const gone = all.filter((k) => !(rows.get(k) || {}).temp);
    if (!gone.length) return;
    const list = (host.memento && host.memento.get(CLOSED_KEY)) || [];
    const at = now();
    const add = gone.map((k) => { const r = rows.get(k); const [s, id] = JSON.parse(k); return { k, s, id, title: r ? r.title : '', where: whereOf(k) || '', at }; });
    const keep = add.concat(list.filter((c) => !gone.includes(c.k))).slice(0, CLOSED_KEEP);
    if (host.memento) Promise.resolve(host.memento.update(CLOSED_KEY, keep)).catch(() => {});
    if (host.closed) { try { host.closed(gone); } catch (_) { /* a failing host callback is ignored */ } }
  }
  const tellsClosings = (sourceId) => { const e = entryOf(sourceId); return !!e && sources.supports(e.source, 'sessionClose'); };
  function noteClosed(was, next) {
    const gone = [...was.here].filter((k) => !next.here.has(k) && !tellsClosings(JSON.parse(k)[0]));
    remember(gone, (k) => was.where.get(k));
  }
  const closedList = () => ((host.memento && host.memento.get(CLOSED_KEY)) || []).filter((c) => c && typeof c.k === 'string');

  /* ── reading the sources ── */
  async function listOne(e) {
    const fn = gated(e.source, 'sessions', 'listSessions');
    if (!fn) return;
    const st = lists.get(e.id) || { sessions: [], problem: '', complete: false, at: 0, dirty: true };
    lists.set(e.id, st);
    st.dirty = false;
    const out = [];
    let cursor = null, pages = 0, problem = '';
    while (out.length < MAX_SESSIONS) {
      let answer;
      try { answer = await settle(fn({ folders: folders(), cursor, limit: PAGE }), pageMs, null); } catch (_) { answer = null; }
      const list = sources.get(answer, 'sessions');
      if (!Array.isArray(list)) { problem = `${sources.labelOf(e.source)} did not list its conversations in time`; break; }
      for (const raw of list) { const s = sessionOf(raw); if (s) out.push(s); if (out.length >= MAX_SESSIONS) break; }
      const next = sources.get(answer, 'cursor');
      cursor = typeof next === 'string' && next ? next : null;
      pages++;
      if (!cursor || pages >= 1000) break;
    }
    if (problem && out.length === 0 && st.sessions.length) { st.problem = problem; st.complete = false; return; }
    st.sessions = out;
    st.problem = problem;
    st.complete = !problem;
    st.at = now();
    await importOnce(e);
  }

  async function importOnce(e) {
    if (store.imported(e.id)) return;
    const fn = gated(e.source, 'sessionImport', 'importSessions');
    if (fn) {
      let got = null;
      try { got = await settle(fn({ folders: folders() }), pageMs, null); } catch (_) { got = null; }
      if (!got) return;
      /* Any id the source names, listed yet or not: one the source has not read yet when the list first sees it, as an
         archived conversation in a folder read later, would otherwise miss the one import it has. */
      const mine = (id) => sources.usableId(id);
      for (const a of Array.isArray(sources.get(got, 'archived')) ? sources.get(got, 'archived') : []) {
        const id = sources.get(a, 'sessionId');
        if (mine(id)) store.archive([[e.id, id]], true, { since: moment(sources.get(a, 'at')), keepPin: true });
      }
      const byName = new Map(store.groups().map((g) => [g.name.toLowerCase(), g.id]));
      for (const g of Array.isArray(sources.get(got, 'groups')) ? sources.get(got, 'groups') : []) {
        const name = str(sources.get(g, 'name'), 100).trim();
        const members = (Array.isArray(sources.get(g, 'sessionIds')) ? sources.get(g, 'sessionIds') : []).filter(mine);
        if (!name || !members.length) continue;
        let id = byName.get(name.toLowerCase());
        if (!id) { id = store.newGroup(name); if (!id) continue; byName.set(name.toLowerCase(), id); }
        const archived = new Set(members.filter((m) => store.record(e.id, m).archived));
        store.setGroup(members.filter((m) => !archived.has(m)).map((m) => [e.id, m]), id);
      }
      const pinned = (Array.isArray(sources.get(got, 'pinned')) ? sources.get(got, 'pinned') : []).filter(mine);
      if (pinned.length) store.pin(pinned.map((m) => [e.id, m]), true);
      const colors = sources.get(got, 'colors');
      if (colors && typeof colors === 'object') for (const id of Object.keys(colors)) if (mine(id) && COLORS.includes(colors[id])) store.color([[e.id, id]], colors[id]);
    }
    store.markImported(e.id);
  }

  /* ── rows ── */
  function build() {
    const next = new Map();
    const closedAt = new Map(closedList().map((c) => [c.k, c.at]));
    const s = settings();
    let waitOf = null;
    try { waitOf = host.waits ? host.waits() : null; } catch (_) { waitOf = null; }
    for (const e of entries()) {
      const st = lists.get(e.id);
      for (const x of (st && st.sessions) || []) {
        const k = keyOf(e.id, x.sessionId);
        const rec = store.record(e.id, x.sessionId);
        const others = elsewhereByKey.get(k) || [];
        /* A VS Code window the source names stands for one whose entry this window cannot see, so it is dropped once an
           entry names the window. */
        const elsewhere = others.map((w) => ({ kind: 'vscode', label: windowLabel(w), detail: [], running: false, known: true }))
          .concat(x.elsewhere.filter((y) => y.kind !== 'vscode' || !others.length));
        /* When another window reports this conversation waiting before its source's own list says so, the row is drawn
           waiting here too, so that its dot and every count of the conversations that need the user change together. */
        let wait = null;
        try { wait = x.activity === 'waiting' || !waitOf ? null : waitOf(e.id, x.sessionId) || null; } catch (_) { wait = null; }
        const own = wait ? Object.assign({}, x, { activity: 'waiting', waitingFor: wait.waitingFor || null, detail: true }) : x;
        let questions = 0;
        /* `near` has asksOf read the plan however long ago the conversation was last active. */
        const near = look.here.has(k) || elsewhere.length > 0 || rules.busy(own);
        try { questions = host.asksOf ? Number(host.asksOf(e.id, own, { near })) || 0 : 0; } catch (_) { questions = 0; }
        next.set(k, Object.assign({}, own, { key: k, sourceId: e.id, asks: questions > 0, questions, here: look.here.has(k), elsewhere: look.here.has(k) ? [] : elsewhere,
          group: rec.group, archived: rec.archived, archivedAt: rec.archivedAt, pinned: rec.pinned, color: rec.color,
          seenAt: Math.max(rec.seenAt, store.since()), unreadMark: rec.unreadMark, closedAt: look.here.has(k) ? 0 : closedAt.get(k) || 0,
          temp: rec.temp, hidden: !!rec.temp || (s.hideBackground && x.kind !== 'user') }));
      }
    }
    rows = next;
    needList = Object.freeze([...rows.values()].filter((r) => !r.hidden && rules.passes(r, 'needs')).map((r) => Object.freeze({
      key: r.key, sourceId: r.sourceId, sessionId: r.sessionId, title: withoutMarks(r.title) || r.sessionId, cwd: r.cwd || '',
      waitingFor: r.activity === 'waiting' ? r.waitingFor || null : null, dialog: rules.dialogOf(r), questions: r.questions || 0 })));
    quietList = Object.freeze([...rows.values()].filter((r) => r.hidden && rules.passes(r, 'needs')).map((r) => Object.freeze([r.sourceId, r.sessionId])));
  }

  /* When the list will delete each conversation, by source; onDidChangeSessionDeletionDue fires when that changes. */
  function dueOf(sourceId) {
    const s = settings();
    const out = {};
    for (const r of rows.values()) if (r.sourceId === sourceId) out[r.sessionId] = rules.deleteDueAt(r, { days: +s.deleteAfterDays, on: s.deleteArchived !== false });
    return Object.freeze(out);
  }
  function tellDue() {
    const s = settings();
    const opts = { days: +s.deleteAfterDays, on: s.deleteArchived !== false };
    const parts = new Map(entries().map((e) => [e.id, []]));
    for (const r of rows.values()) {
      const p = parts.get(r.sourceId);
      if (p) p.push(r.sessionId, rules.deleteDueAt(r, opts));
    }
    for (const [id, p] of parts) {
      const sig = p.join('\n');
      if (dueSig.get(id) === sig) continue;
      const had = dueSig.has(id);
      dueSig.set(id, sig);
      if (had) for (const fn of dueListeners) { try { fn({ sourceId: id }); } catch (_) { /* a failing listener is ignored */ } }
    }
  }

  /* A source that keeps its own record of what was read is told what the list marks as seen (noteSeen). */
  function tellSeen(list, seen) {
    for (const e of entries()) {
      const ids = list.filter((r) => r.sourceId === e.id).map((r) => r.sessionId);
      const fn = ids.length ? gated(e.source, 'sessionSeen', 'noteSeen') : null;
      if (fn) { try { Promise.resolve(fn(ids, !!seen)).catch(() => {}); } catch (_) { /* the source keeps its own record as it is */ } }
    }
  }
  /*
   * The conversation in front is seen once it has stayed in front SEEN_AFTER_MS: a tab brought forward for a moment, as
   * a loader does to every restored tab, or passed over on the way to another, is not read. One the user marked unread
   * while it was in front is held unread until another comes to the front or openRow lets it go. A source's own `unseen`
   * is the source's to clear, as it does when the user looks at the conversation in its agent.
   */
  let frontKey = '', frontSince = 0, seenTimer = 0;
  const heldUnread = new Set();
  function markSeen() {
    const k = look.front || '';
    if (k !== frontKey) { frontKey = k; frontSince = now(); heldUnread.clear(); }
    const r = k && rows.get(k);
    if (!r || !r.detail || heldUnread.has(k) || !(r.lastReplyAt > r.seenAt || r.unreadMark)) return;
    const wait = SEEN_AFTER_MS - (now() - frontSince);
    if (wait > 0) {
      if (!seenTimer) seenTimer = setTimeout(() => { seenTimer = 0; schedule(0); }, wait + 20);
      return;
    }
    store.seen(r.sourceId, r.sessionId, r.lastReplyAt || 0);
    Object.assign(r, { seenAt: Math.max(+r.seenAt || 0, +r.lastReplyAt || 0), unreadMark: false });
    tellSeen([r], true);
  }

  /* A new conversation started for a group is put there once it shows in this window. */
  function placeNew() {
    if (!pendingGroup) return;
    if (now() - pendingGroup.at > 30 * 60e3) { pendingGroup = null; return; }
    const fresh = [...rows.values()].filter((r) => r.sourceId === pendingGroup.sourceId && r.createdAt >= pendingGroup.at - 2000 && !r.group && !r.archived)
      .sort((a, b) => (b.here - a.here) || (a.createdAt - b.createdAt));
    if (!fresh.length) return;
    store.setGroup([[fresh[0].sourceId, fresh[0].sessionId]], pendingGroup.groupId);
    pendingGroup = null;
  }

  /* archive() from another window, or any other process, writes this project's record; the list reads it again at once
     rather than at its next refresh. */
  let storeWatch = null;
  function watchStore() {
    if (storeWatch) { try { storeWatch.close(); } catch (_) { /* gone */ } storeWatch = null; }
    if (closed) return;
    try {
      const dir = shared('session-list');
      if (!host.trusted || host.trusted()) fs.mkdirSync(dir, { recursive: true });
      const w = fs.watch(dir, (_ev, name) => { if (!name || String(name) === `${project.key}.json`) schedule(30); });
      w.on('error', () => { try { w.close(); } catch (_) { /* gone */ } if (storeWatch === w) storeWatch = null; });
      storeWatch = w;
    } catch (e) { if (!host.trusted || host.trusted()) say(`session list: watching the record of ${project.label} failed: ${(e && e.message) || e}`); }
  }
  watchStore();

  /* ── which projects the open windows list, for archive() ── */
  /* Each window writes its list's project and the keys of the rows it shows to
     shared('session-list')/windows/<pid>.json, when they change and every SHOWN_EVERY_MS. An entry older than
     SHOWN_STALE_MS, or whose process is gone, counts as closed. One not written for SHOWN_DROP_MS was left by a window
     that did not close cleanly, and a window that may write removes it when it reads the folder; one that cannot be
     read is judged by its modification time. Removal goes by time alone, since the shared folder can be on a home
     folder that other machines use too. */
  const SHOWN_EVERY_MS = 30000, SHOWN_STALE_MS = 120000, SHOWN_DROP_MS = 10 * 60000;
  const shownFile = () => path.join(shared('session-list'), 'windows', `${pid}.json`);
  let shownSig = '', shownAt = 0;
  function publishShown(force) {
    /* Nothing is written to the shared folder in Restricted Mode. */
    if (closed || (host.trusted && !host.trusted())) return;
    if (!storeWatch) watchStore();
    const keys = [...rows.keys()].sort();
    const sig = JSON.stringify([project.key, keys]);
    if (!force && sig === shownSig && now() - shownAt < SHOWN_EVERY_MS) return;
    const file = shownFile();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ format: 1, at: now(), project: project.key, label: project.label, keys: keys.map((k) => JSON.parse(k)) }));
      fs.renameSync(tmp, file);
      shownSig = sig;
      shownAt = now();
    } catch (e) { say(`session list: writing ${file} failed: ${(e && e.message) || e}`); }
  }
  const shownTimer = setInterval(() => publishShown(true), SHOWN_EVERY_MS);
  if (shownTimer.unref) shownTimer.unref();
  /* project key -> Set of row keys; `labels`: project key -> name; `pids`: row key -> the process ids of the windows
     whose list has it. */
  function shownElsewhere() {
    const out = new Map();
    out.labels = new Map();
    out.pids = new Map();
    const dir = path.dirname(shownFile());
    const mayDrop = !(host.trusted && !host.trusted());
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)); } catch (_) { return out; }
    for (const n of names) {
      const other = Number(n.slice(0, -5));
      if (other === pid) continue;
      const file = path.join(dir, n);
      let d = null;
      try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { d = null; }
      if (mayDrop) {
        let at = d && Number.isFinite(d.at) ? d.at : NaN;
        if (!Number.isFinite(at)) { try { at = fs.statSync(file).mtimeMs; } catch (_) { at = NaN; } }
        if (now() - at >= SHOWN_DROP_MS) { try { fs.unlinkSync(file); } catch (_) { /* already gone */ } continue; }
      }
      if (!d || d.format !== 1 || typeof d.project !== 'string' || !Array.isArray(d.keys) || !(now() - d.at < SHOWN_STALE_MS)) continue;
      try { process.kill(other, 0); } catch (e) { if (e.code !== 'EPERM') continue; }
      if (!out.has(d.project)) out.set(d.project, new Set());
      if (typeof d.label === 'string' && d.label) out.labels.set(d.project, d.label.slice(0, 120));
      for (const k of d.keys) {
        if (!Array.isArray(k) || k.length !== 2) continue;
        const key = keyOf(k[0], k[1]);
        out.get(d.project).add(key);
        if (!out.pids.has(key)) out.pids.set(key, []);
        if (!out.pids.get(key).includes(other)) out.pids.get(key).push(other);
      }
    }
    return out;
  }
  /* Archives conversations of `sourceId` the way a row's Archive button does, in the record of every project whose list
     in any open window on this machine shows them. */
  async function archiveFor(sourceId, ids) {
    const ro = !!(host.trusted && !host.trusted());
    const others = ro ? new Map() : shownElsewhere();
    const out = [];
    const touched = new Map();
    for (const id of ids) {
      if (ro) { out.push({ sessionId: id, outcome: 'refused', reason: 'this window is in Restricted Mode' }); continue; }
      const k = keyOf(sourceId, id);
      const projects = new Set(rows.has(k) ? [project.key] : []);
      for (const [pk, keys] of others) if (keys.has(k)) projects.add(pk);
      if (!projects.size) { out.push({ sessionId: id, outcome: 'notListed', reason: "no open window's session list shows it" }); continue; }
      for (const pk of projects) {
        if (!touched.has(pk)) touched.set(pk, pk === project.key ? store : createStore({ dir: shared('session-list'), key: pk, now, log: say }));
        touched.get(pk).archive([[sourceId, id]], true);
      }
      out.push({ sessionId: id, outcome: 'archived', reason: '' });
    }
    for (const [pk, st] of touched) { st.flush(); if (pk !== project.key) st.dispose(); }
    if (touched.size) schedule(0);
    return out;
  }

  /* ── automatic archiving and deleting ── */
  let sweeping = null;
  function sweepLock() {
    const dir = shared('session-list');
    const p = path.join(dir, `${project.key}.sweep`);
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { /* the mkdir below reports it */ }
    try { fs.mkdirSync(p); return () => { try { fs.rmdirSync(p); } catch (_) { /* gone */ } }; } catch (_) { /* taken */ }
    try { if (now() - fs.statSync(p).mtimeMs > SWEEP_LOCK_STALE_MS) { fs.rmdirSync(p); fs.mkdirSync(p); return () => { try { fs.rmdirSync(p); } catch (_) { /* gone */ } }; } } catch (_) { /* another took it */ }
    return null;
  }
  /* `now` skips the hour since the last pass, as when the user has just changed when to archive or delete. */
  async function sweep({ now: soon = false } = {}) {
    if (sweeping || closed || !(host.trusted ? host.trusted() : true)) return { ran: false, why: 'busy or not trusted' };
    if (!soon && now() - store.sweepAt() < SWEEP_EVERY_MS) return { ran: false, why: 'done lately' };
    const release = sweepLock();
    if (!release) return { ran: false, why: 'another window is on it' };
    sweeping = (async () => {
      try {
        const s = settings();
        const groupIds = new Set(store.groups().map((g) => g.id));
        const archived = [], deleted = [], refused = [];
        for (const e of entries()) {
          const st = lists.get(e.id);
          if (!st || !st.complete) continue;
          const mine = [...rows.values()].filter((r) => r.sourceId === e.id && !r.temp);
          const due = mine.filter((r) => rules.archiveDue(r, { days: +s.archiveAfterDays, now: now(), groups: groupIds }));
          if (due.length) { store.archive(due.map((r) => [r.sourceId, r.sessionId]), true, { keepPin: true }); archived.push(...due); }
          const gone = mine.filter((r) => rules.deleteDue(r, { days: +s.deleteAfterDays, on: s.deleteArchived !== false, now: now() }));
          if (gone.length && capsOf(e.source).delete) {
            const results = await runAction(e, 'delete', gone.map((r) => r.sessionId), {});
            for (const r of results) (r.outcome === 'done' ? deleted : refused).push(Object.assign({ title: (rows.get(keyOf(e.id, r.sessionId)) || {}).title || r.sessionId }, r));
            dropDeleted(e, results);
          }
        }
        store.swept();
        store.flush();
        if (archived.length) say(`session list: archived ${archived.length} conversation${archived.length === 1 ? '' : 's'} inactive for ${s.archiveAfterDays} days or more`);
        if (deleted.length) say(`session list: deleted ${deleted.length} archived conversation${deleted.length === 1 ? '' : 's'}: ${deleted.map((d) => `"${d.title}"`).join(', ')}`);
        if (refused.length) say(`session list: left alone ${refused.map((d) => `"${d.title}" (${d.reason || d.outcome})`).join(', ')}`);
        return { ran: true, archived: archived.length, deleted: deleted.length, refused: refused.length };
      } finally { release(); }
    })();
    try { return await sweeping; } finally { sweeping = null; }
  }

  /* ── temporary conversations ── */
  const startedAt = now();
  const tempListeners = new Set();
  const tempSig = new Map();
  /* Temporary conversations this window has shown, or registered, since it last saw them closed. The window whose tab
     closed one tells the user even when that shows only refreshes later: once its process ends, its source's list is
     complete again, or its source first lists it. */
  const tempSeenHere = new Set();
  let tempTimer = null, tempDeleting = null;
  const graceMs = () => Math.max(1, Math.min(1440, Math.round(+settings().tempMinutes) || 10)) * 60e3;
  const canTemp = (sourceId) => { const e = entryOf(sourceId); return !!e && sources.supports(e.source, 'temporary'); };
  /* sourceId -> Set of its temporary session ids, from the store. */
  function tempIds() {
    const out = new Map();
    for (const [sourceId, sessionId] of store.temps()) {
      if (!out.has(sourceId)) out.set(sourceId, new Set());
      out.get(sourceId).add(sessionId);
    }
    return out;
  }
  const isTemporary = (sourceId, sessionId) => !!store.record(String(sourceId), String(sessionId)).temp;
  const temporaryIds = (sourceId) => Object.freeze([...(tempIds().get(String(sourceId)) || [])].sort());
  /* onDidChangeTemporary fires for each source whose temporary ids changed since the last look. */
  function tellTemp() {
    const ids = tempIds();
    const seen = new Set([...tempSig.keys(), ...ids.keys()]);
    for (const sourceId of seen) {
      const sig = JSON.stringify([...(ids.get(sourceId) || [])].sort());
      if (tempSig.get(sourceId) === sig) continue;
      const had = tempSig.has(sourceId) || sig !== '[]';
      tempSig.set(sourceId, sig);
      if (had) for (const fn of tempListeners) { try { fn({ sourceId }); } catch (_) { /* a failing listener is ignored */ } }
    }
  }
  const setTemp = (pairs, value) => { store.setTemp(pairs, value); store.flush(); tellTemp(); };
  /* Whether a listed conversation is too old for addTemporary() at `at`: the user's last message, or, when the source
     gives none, the conversation's start, is more than TEMP_NEW_MS before `at`. The start time
     alone does not decide when lastUserAt is there: an agent can start a conversation minutes before its first
     message, as Codex does with a thread it prepares while the user types. A row with neither time does not count
     as new. */
  const tooOldToAdd = (r, at) => (r.lastUserAt > 0 ? r.lastUserAt < at - TEMP_NEW_MS
    : !(r.createdAt > 0) || r.createdAt < at - TEMP_NEW_MS);
  /* For a conversation the source started as temporary itself, and only a new one: the list refuses one it shows as
     too old, and takes one it has not shown yet, checking it once it is listed (checkTemps). */
  function addTemporary(sourceId, sessionId, { by = 'source' } = {}) {
    if (host.trusted && !host.trusted()) return { ok: false, reason: 'this window is in Restricted Mode' };
    if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return { ok: false, reason: 'that is not a conversation id' };
    if (!canTemp(sourceId)) return { ok: false, reason: 'that agent has no temporary conversations' };
    if (isTemporary(sourceId, sessionId)) { if (by !== 'supervisor') tempSeenHere.add(keyOf(sourceId, sessionId)); return { ok: true, reason: '' }; }
    const r = rows.get(keyOf(sourceId, sessionId));
    if (r && tooOldToAdd(r, now())) return { ok: false, reason: 'only a new conversation can be made temporary this way' };
    setTemp([[sourceId, sessionId]], { by: by === 'supervisor' ? 'supervisor' : 'source', addedAt: now() });
    if (by !== 'supervisor') tempSeenHere.add(keyOf(sourceId, sessionId));
    say(`session list: ${sourceId} ${sessionId} registered as temporary by its ${by === 'supervisor' ? 'supervisor' : 'source'}`
      + (by === 'supervisor' ? '' : '; this window tells the user when it is closed'));
    schedule(0);
    return { ok: true, reason: '' };
  }
  function keepTemp(key) {
    const r = rows.get(key);
    if (!r || !r.temp) return;
    setTemp([[r.sourceId, r.sessionId]], null);
    tempSeenHere.delete(key);
    say(`session list: "${r.title || r.sessionId}" is kept as an ordinary conversation`);
    schedule(0);
  }
  function deleteTempNow(key) {
    const r = rows.get(key);
    if (!r || !r.temp) return;
    const at = now();
    setTemp([[r.sourceId, r.sessionId]], Object.assign({}, r.temp, { closedAt: r.temp.closedAt || at, deleteAt: at }));
    r.temp = Object.assign({}, r.temp, { closedAt: r.temp.closedAt || at, deleteAt: at });
    deleteDueTemps().catch((err) => say(`session list: deleting a temporary conversation: ${(err && err.message) || err}`));
  }
  function tellTempClosed(r, ms) {
    const mins = Math.round(ms / 60e3);
    const title = withoutMarks(r.title) || r.sessionId;
    Promise.resolve(noticeTime.info(vscode, `Temporary conversation "${title}" was closed. It will be deleted in ${mins} minute${mins === 1 ? '' : 's'}.`, 'Keep', 'Delete Now'))
      .then((pick) => { if (pick === 'Keep') keepTemp(r.key); else if (pick === 'Delete Now') deleteTempNow(r.key); }, () => {});
  }
  const openNow = (r) => r.here || r.elsewhere.length > 0 || rules.busy(r);
  /*
   * After each build, brings the closing and due times of temporary rows in the store up to date. `was` is the previous
   * `look`. A record a source or a supervisor added before the list showed its conversation is dropped if the
   * conversation turns out too old for addTemporary().
   * Records whose conversation the source no longer lists, when its list is complete, are dropped after TEMP_GONE_MS.
   */
  function checkTemps(was) {
    if (closed || (host.trusted && !host.trusted())) return;
    const ms = graceMs();
    for (const [sourceId, sessionId] of store.temps()) { const k = keyOf(sourceId, sessionId); if (look.here.has(k)) tempSeenHere.add(k); }
    for (const r of rows.values()) {
      if (!r.temp) continue;
      if (r.here) tempSeenHere.add(r.key);
      else if (tempSeenHere.has(r.key) && r.elsewhere.some((x) => x.kind === 'vscode')) {
        tempSeenHere.delete(r.key);
        say(`session list: temporary conversation "${r.title || r.sessionId}" is open in ${r.elsewhere.filter((x) => x.kind === 'vscode').map((x) => x.label || 'another window').join(', ')}; that window tells the user when it closes`);
      }
      const st = lists.get(r.sourceId);
      if (!st || !st.complete) continue;
      const pair = [[r.sourceId, r.sessionId]];
      if ((r.temp.by === 'source' || r.temp.by === 'supervisor') && tooOldToAdd(r, r.temp.addedAt)) {
        setTemp(pair, null);
        tempSeenHere.delete(r.key);
        r.temp = null;
        say(`session list: "${r.title || r.sessionId}" is not temporary: it is older than a conversation added as temporary can be`);
        schedule(0);
        continue;
      }
      if (openNow(r)) {
        if (r.temp.closedAt) { setTemp(pair, Object.assign({}, r.temp, { closedAt: 0, deleteAt: 0 })); r.temp = Object.assign({}, r.temp, { closedAt: 0, deleteAt: 0 }); }
        continue;
      }
      const seen = tempSeenHere.delete(r.key), before = was.here.has(r.key);
      const closedHere = seen || before;
      if (r.temp.closedAt) continue;
      if (!closedHere && now() - startedAt < TEMP_SETTLE_MS) continue;
      const at = now();
      r.temp = Object.assign({}, r.temp, { closedAt: at, deleteAt: at + ms });
      setTemp(pair, r.temp);
      say(`session list: temporary conversation "${r.title || r.sessionId}" closed; deleted at ${stampOf(at + ms)} unless kept; `
        + (closedHere ? 'this window showed it, so it tells the user' : 'this window did not show it, so it tells nobody')
        + ` (shown here: ${seen ? 'yes' : 'no'}; open here at the last look: ${before ? 'yes' : 'no'}; held elsewhere by: ${r.elsewhere.map((x) => x.kind).join(', ') || 'nothing'})`);
      if (closedHere) tellTempClosed(r, ms);
    }
    for (const [sourceId, sessionId, t] of store.temps()) {
      const st = lists.get(sourceId);
      if (!st || !st.complete || rows.has(keyOf(sourceId, sessionId))) continue;
      if (now() - Math.max(t.addedAt, t.closedAt) > TEMP_GONE_MS) { setTemp([[sourceId, sessionId]], null); tempSeenHere.delete(keyOf(sourceId, sessionId)); }
    }
    armTempTimer();
  }
  /* A timer for the next due time, so a delete does not wait for the next refresh; the store, not this timer, keeps
     the time. */
  function armTempTimer() {
    if (tempTimer) { clearTimeout(tempTimer); tempTimer = null; }
    if (closed) return;
    const next = [...rows.values()].filter((r) => r.temp && r.temp.deleteAt > 0).reduce((m, r) => Math.min(m, r.temp.deleteAt), Infinity);
    if (!Number.isFinite(next)) return;
    tempTimer = setTimeout(() => { tempTimer = null; schedule(0); }, Math.min(Math.max(0, next - now()) + 50, 2 ** 31 - 1));
    if (tempTimer.unref) tempTimer.unref();
  }
  /* Asks each source to delete its temporary conversations past due and closed, holding the project's sweep lock so
     that one window does it. A refused or failed delete keeps the record, for the next try. A call while one runs
     waits for that one. */
  function deleteDueTemps() {
    if (tempDeleting) return tempDeleting;
    if (closed || (host.trusted && !host.trusted())) return Promise.resolve({ ran: false });
    const due = [...rows.values()].filter((r) => r.temp && r.temp.deleteAt > 0 && r.temp.deleteAt <= now() && !openNow(r));
    if (!due.length) return Promise.resolve({ ran: false });
    const release = sweepLock();
    if (!release) { schedule(5000); return Promise.resolve({ ran: false }); }
    tempDeleting = deleteTemps(due, release).finally(() => { tempDeleting = null; });
    return tempDeleting;
  }
  async function deleteTemps(due, release) {
    const deleted = [], left = [];
    try {
      for (const e of entries()) {
        const mine = due.filter((r) => r.sourceId === e.id);
        if (!mine.length || !sources.supports(e.source, 'temporary')) continue;
        const results = await runAction(e, 'delete', mine.map((r) => r.sessionId), { temporary: true });
        for (const res of results) {
          const r = rows.get(keyOf(e.id, res.sessionId)) || {};
          if (res.outcome === 'done') { tempSeenHere.delete(keyOf(e.id, res.sessionId)); if (r.temp) r.temp = null; deleted.push(r.title || res.sessionId); }
          else left.push(`"${r.title || res.sessionId}" (${res.reason || res.outcome})`);
        }
        dropDeleted(e, results);
      }
      store.flush();
      tellTemp();
    } finally { release(); }
    if (deleted.length) say(`session list: deleted temporary conversation${deleted.length === 1 ? '' : 's'} ${deleted.map((t) => `"${t}"`).join(', ')}`);
    if (left.length) say(`session list: temporary conversation${left.length === 1 ? '' : 's'} left for the next try: ${left.join(', ')}`);
    schedule(0);
    return { ran: true, deleted: deleted.length, left: left.length };
  }

  /* ── actions ── */
  function runAction(e, action, ids, args) {
    const fn = sources.get(e.source, 'runSessionAction');
    /* Opening only reads; every other action is refused until the workspace is trusted. */
    if (typeof fn !== 'function' || (action !== 'open' && host.trusted && !host.trusted())) return Promise.resolve(resultsOf(null, ids, 'Agent Plus does nothing in Restricted Mode'));
    const prev = queues.get(e.id) || Promise.resolve();
    const go = prev.then(() => settle(Promise.resolve().then(() => fn.call(e.source, action, ids, args || {})), actionMs, null))
      .then((answer) => resultsOf(answer, ids, answer ? '' : 'the agent did not answer in time'));
    queues.set(e.id, go.catch(() => {}));
    return go;
  }

  const entryOf = (sourceId) => entries().find((e) => e.id === sourceId) || null;
  /* The conversations of source `e` that a delete reports done leave the store and this copy of the source's list at
     once. Otherwise, until the source stops listing them, they would be drawn without a record, as if never
     archived. */
  function dropDeleted(e, results) {
    const ids = new Set(results.filter((r) => r.outcome === 'done').map((r) => r.sessionId));
    if (!ids.size) return;
    store.forget([...ids].map((id) => [e.id, id]));
    const st = lists.get(e.id);
    if (st) st.sessions = st.sessions.filter((x) => !ids.has(x.sessionId));
  }
  const tell = (text) => { try { noticeTime.info(vscode, text); } catch (_) { /* nothing to show it in */ } };
  const warn = (text) => { try { noticeTime.warning(vscode, text); } catch (_) { /* nothing to show it in */ } };

  async function openRow(key, where) { return (await opening(key, where, false)).outcome; }

  async function opening(key, where, quiet) {
    const r = rows.get(key);
    if (!r) return { outcome: 'gone', reason: 'it is not in this window\'s session list' };
    /* A conversation opened from the list counts as seen, even one marked unread while it was already in front. */
    if (heldUnread.delete(key)) { if (frontKey === key) frontSince = now(); schedule(); }
    const e = entryOf(r.sourceId);
    if (!e) return { outcome: 'gone', reason: 'its agent is not registered in this window' };
    if (r.here) { await sources.call(e.source, 'reveal', [r.sessionId, { title: r.title, cwd: r.cwd }], false); return { outcome: 'here', reason: '' }; }
    /* A conversation shown in another window is brought forward in that window. If that window does not answer, it is
       not opened here as well, since two windows would then write the same conversation. */
    const vs = r.elsewhere.find((x) => x.kind === 'vscode');
    if (vs) {
      if (quiet) return { outcome: 'elsewhere', reason: `it is open in ${vs.label}` };
      const got = host.open ? await host.open({ sourceId: r.sourceId, sessionId: r.sessionId, title: r.title, cwd: r.cwd }) : 'nowhere';
      if (got && got !== 'nowhere') return { outcome: 'sent', reason: '' };
      tell(`"${r.title || r.sessionId}" is open in ${vs.label}, which did not answer. Close it there, or reload that window, to open it here.`);
      return { outcome: 'elsewhere', reason: `it is open in ${vs.label}, which did not answer` };
    }
    const out = r.elsewhere.find((x) => x.kind !== 'vscode');
    if (out) {
      if (!quiet) tell(`"${r.title || r.sessionId}" is open in ${out.label}. Close it there first, so that two programs do not write the same conversation.`);
      return { outcome: 'elsewhere', reason: `it is open in ${out.label}; close it there first, so that two programs do not write the same conversation` };
    }
    const caps = capsOf(e.source);
    const closedWhere = (closedList().find((c) => c.k === key) || {}).where;
    const at = caps.open.includes(where) ? where : caps.open.includes(closedWhere) ? closedWhere : caps.open[0];
    if (!at) {
      if (!quiet) warn(`${sources.labelOf(e.source)} cannot open conversations from this list.`);
      return { outcome: 'nowhere', reason: `${sources.labelOf(e.source)} cannot open conversations from the session list` };
    }
    const [res] = await runAction(e, 'open', [r.sessionId], { where: at });
    if (res.outcome !== 'done' && !quiet) warn(`"${r.title || r.sessionId}" could not be opened: ${res.reason || res.outcome}`);
    return { outcome: res.outcome, reason: res.outcome === 'done' ? '' : String(res.reason || res.outcome) };
  }

  /* With `temporary`, a source that cannot tell the new id yet answers '' and registers the conversation itself once
     it knows it (addTemporary), so the list does not guess which new conversation it was. */
  async function create(sourceId, where, groupId, { temporary = false } = {}) {
    const e = entryOf(sourceId);
    if (!e) return 'gone';
    const caps = capsOf(e.source);
    const can = temporary ? caps.temporary : caps.create;
    if (temporary && !can.length) { warn(`${sources.labelOf(e.source)} cannot start temporary conversations.`); return 'nowhere'; }
    const at = can.includes(where) ? where : can[0];
    if (!at) return 'nowhere';
    if (host.globalMemento) Promise.resolve(host.globalMemento.update(LAST_NEW_KEY, { ...lastNew(), where: at })).catch(() => {});
    const res = await runAction(e, 'create', [], temporary ? { where: at, temporary: true } : { where: at });
    const made = res.find((x) => x.outcome === 'done');
    if (!made) { warn(`No new conversation: ${(res[0] && res[0].reason) || 'the agent did not start one'}`); return 'failed'; }
    if (temporary) {
      if (made.sessionId) { setTemp([[sourceId, made.sessionId]], { by: 'user', addedAt: now() }); tempSeenHere.add(keyOf(sourceId, made.sessionId)); }
      schedule();
      return 'done';
    }
    if (groupId) {
      if (made.sessionId) store.setGroup([[sourceId, made.sessionId]], groupId);
      else pendingGroup = { sourceId, groupId, at: now() };
    }
    schedule();
    return 'done';
  }

  function chooseNew(sourceId, where) {
    if (!entryOf(sourceId)) return;
    chosenNew = sourceId;
    if (!host.globalMemento) { schedule(0); return; }
    Promise.resolve(host.globalMemento.update(LAST_NEW_KEY, { ...lastNew(), where: where === 'sidebar' ? 'sidebar' : 'tab', agent: sourceId })).then(() => schedule(0), () => schedule(0));
  }
  function newSourceOf(srcs) {
    const can = srcs.filter((x) => (x.create || []).length);
    if (can.some((x) => x.id === chosenNew)) return chosenNew;
    const rank = (x) => { const i = NEW_ORDER.indexOf(x.id); return i < 0 ? NEW_ORDER.length : i; };
    const first = can.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])[0];
    return first ? first[0].id : (srcs[0] || {}).id || '';
  }

  async function rename(key, title) {
    const r = rows.get(key);
    const e = r && entryOf(r.sourceId);
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    if (!r || !e || !clean || clean === r.title) return 'nothing';
    const out = r.elsewhere.find((x) => x.running || x.kind !== 'vscode');
    if (out && rules.busy(r)) { tell(`"${r.title}" runs in ${out.label}, which would write its old title back. Rename it there.`); return 'refused'; }
    const [res] = await runAction(e, 'rename', [r.sessionId], { title: clean, by: 'user' });
    /* The new title stands until the next listing, so that a rename right after it, even back to the old title, is
       compared with the new one. */
    if (res.outcome === 'done' && !Object.isFrozen(r)) r.title = clean;
    else if (res.outcome !== 'done') warn(`"${r.title}" was not renamed: ${res.reason || res.outcome}`);
    schedule();
    return res.outcome;
  }

  /* rename() of the core's interface: the same action as Rename on a row, for a conversation of `sourceId` whether or
     not this list shows it, with who asked for the title. Tells the user nothing. */
  async function renameFor(sourceId, sessionId, title, { by = 'user', steward = '' } = {}) {
    const e = entryOf(sourceId);
    if (!e) return { outcome: 'refused', reason: 'its agent is not registered in this window' };
    if (!capsOf(e.source).rename) return { outcome: 'refused', reason: `${sources.labelOf(e.source)} cannot rename conversations from here` };
    const r = rows.get(keyOf(sourceId, sessionId));
    const out = r && r.elsewhere.find((x) => x.running || x.kind !== 'vscode');
    if (out && rules.busy(r)) return { outcome: 'refused', reason: `it runs in ${out.label}, which would write its old title back` };
    const [res] = await runAction(e, 'rename', [sessionId], { title, by, steward });
    if (res.outcome === 'done' && r && !Object.isFrozen(r)) r.title = title;
    schedule();
    return { outcome: res.outcome, reason: res.outcome === 'done' ? '' : String(res.reason || res.outcome) };
  }

  /* For closeConversation() of the core's interface: runs the source's runSessionAction('close') whether or not this
     list shows the conversation. src/views.js calls it once it has found the conversation shown here and not busy. */
  async function closeFor(sourceId, sessionId) {
    const e = entryOf(sourceId);
    if (!e) return { outcome: 'refused', reason: 'its agent is not registered in this window' };
    if (!capsOf(e.source).close) return { outcome: 'refused', reason: `${sources.labelOf(e.source)} cannot close conversations from here` };
    const [res] = await runAction(e, 'close', [sessionId], {});
    schedule();
    return { outcome: res.outcome, reason: res.outcome === 'done' ? '' : String(res.reason || res.outcome) };
  }

  async function remove(keys) {
    const want = keys.map((k) => rows.get(k)).filter(Boolean);
    const blocked = want.map((r) => [r, rules.deleteBlocker(r)]).filter(([, why]) => why);
    const go = want.filter((r) => !rules.deleteBlocker(r));
    if (!go.length) { if (blocked.length) tell(`Not deleted: "${blocked[0][0].title}": ${blocked[0][1]}.`); return 'nothing'; }
    const lines2 = [];
    for (const e of entries()) {
      const mine = go.filter((r) => r.sourceId === e.id);
      if (!mine.length) continue;
      let what = null;
      const fn = sources.get(e.source, 'describeDeletion');
      if (typeof fn === 'function') { try { what = await settle(fn.call(e.source, mine.map((r) => r.sessionId)), pageMs, null); } catch (_) { what = null; } }
      const said = new Map((Array.isArray(what) ? what : []).map((w) => [sources.get(w, 'sessionId'), str(sources.get(w, 'what'), 300)]));
      for (const r of mine) lines2.push(`"${r.title || r.sessionId}" (${sources.labelOf(e.source)})${said.get(r.sessionId) ? `: ${said.get(r.sessionId)}` : ''}`);
    }
    if (blocked.length) lines2.push('', ...blocked.map(([r, why]) => `Left alone: "${r.title}": ${why}`));
    lines2.push('', 'This cannot be undone.');
    let pick;
    try {
      pick = await vscode.window.showWarningMessage(go.length === 1 ? `Delete "${go[0].title || go[0].sessionId}" from disk?` : `Delete ${go.length} conversations from disk?`,
        { modal: true, detail: lines2.join('\n') }, 'Delete');
    } catch (_) { pick = undefined; }
    if (pick !== 'Delete') return 'cancelled';
    const failed = [];
    for (const e of entries()) {
      const mine = go.filter((r) => r.sourceId === e.id && !rules.deleteBlocker(rows.get(r.key) || r));
      if (!mine.length) continue;
      const results = await runAction(e, 'delete', mine.map((r) => r.sessionId), {});
      for (const res of results) if (res.outcome !== 'done') failed.push(`"${(rows.get(keyOf(e.id, res.sessionId)) || {}).title || res.sessionId}": ${res.reason || res.outcome}`);
      dropDeleted(e, results);
    }
    if (failed.length) warn(`Not deleted: ${failed.join('; ')}`);
    schedule();
    return failed.length ? 'partly' : 'done';
  }

  /* Make Temporary on open, ordinary conversations: once the user confirms, they leave the list. */
  async function makeTemp(keys) {
    const go = keys.map((k) => rows.get(k)).filter((r) => r && r.here && !r.temp && !r.archived && canTemp(r.sourceId));
    if (!go.length) return 'nothing';
    const mins = Math.round(graceMs() / 60e3);
    let pick;
    try {
      pick = await vscode.window.showWarningMessage(go.length === 1 ? `Make "${withoutMarks(go[0].title) || go[0].sessionId}" temporary?` : `Make ${go.length} conversations temporary?`,
        { modal: true, detail: `${go.length === 1 ? 'It leaves' : 'They leave'} the Conversations list and ${go.length === 1 ? 'is' : 'are'} deleted from disk ${mins} minute${mins === 1 ? '' : 's'} after ${go.length === 1 ? 'it is' : 'they are'} closed, unless you choose Keep in the notification.` },
        'Make Temporary');
    } catch (_) { pick = undefined; }
    if (pick !== 'Make Temporary') return 'cancelled';
    setTemp(go.map((r) => [r.sourceId, r.sessionId]), { by: 'convert', addedAt: now() });
    for (const r of go) tempSeenHere.add(r.key);
    schedule(0);
    return 'done';
  }

  /* What the page asks for, by name. `keys` are the rows it acts on. */
  async function act(name, keys, pick) {
    const list = (keys || []).filter((k) => rows.has(k));
    const pairs = list.map((k) => JSON.parse(k));
    const ro = host.trusted && !host.trusted();
    switch (name) {
      case 'openTab': return list[0] && openRow(list[0], 'tab');
      case 'openSidebar': return list[0] && openRow(list[0], 'sidebar');
      case 'pin': if (!ro) store.pin(pairs, true); break;
      case 'unpin': if (!ro) store.pin(pairs, false); break;
      case 'color': if (!ro) store.color(pairs, COLORS.includes(pick) ? pick : null); break;
      case 'markUnread': store.markUnread(pairs, true); for (const k of list) if (k === look.front) heldUnread.add(k); tellSeen(list.map((k) => rows.get(k)), false); break;
      case 'markRead': for (const k of list) { const r = rows.get(k); store.seen(r.sourceId, r.sessionId, r.lastReplyAt || 0); } tellSeen(list.map((k) => rows.get(k)), true); break;
      case 'archive': if (!ro) store.archive(pairs, true); break;
      case 'makeTemp': if (!ro) return makeTemp(list); break;
      case 'unarchive': if (!ro) store.archive(pairs, false); break;
      case 'delete': if (!ro) return remove(list); break;
      case 'addToGroup': if (!ro && pick && store.groupKnown(pick)) store.setGroup(pairs.filter((p) => !store.record(...p).archived), pick); break;
      case 'removeFromGroup': if (!ro) store.setGroup(pairs, null); break;
      case 'newGroupFrom': if (!ro) { const id = store.newGroup('New group'); if (id) { store.setGroup(pairs.filter((p) => !store.record(...p).archived), id); fire(); return { renameGroup: id }; } } break;
      default:
        if (!ro && name.startsWith('own:')) {
          const id = name.slice(4);
          for (const e of entries()) {
            const mine = list.map((k) => rows.get(k)).filter((r) => r.sourceId === e.id && r.actions.includes(id));
            if (!mine.length) continue;
            for (const res of await runAction(e, id, mine.map((r) => r.sessionId), {})) if (res.outcome !== 'done') warn(`${res.reason || `"${id}" did not work`}`);
          }
        }
        break;
    }
    schedule(0);
    return 'done';
  }

  async function groupAct(name, groupId, pick) {
    if (host.trusted && !host.trusted()) return 'refused';
    const order = store.groups();
    const at = order.findIndex((g) => g.id === groupId);
    switch (name) {
      case 'newGroup': { const id = store.newGroup('New group'); schedule(0); return id ? { renameGroup: id } : 'full'; }
      case 'renameGroup': return 'rename';
      case 'moveGroupUp': if (at > 0) store.moveGroup(groupId, order[at - 1].id); break;
      case 'moveGroupDown': if (at >= 0 && at < order.length - 1) store.moveGroup(groupId, order[at + 2] ? order[at + 2].id : null); break;
      case 'deleteGroup': store.deleteGroup(groupId); break;
      case 'newInGroup': {
        const last = (host.globalMemento && host.globalMemento.get(LAST_NEW_KEY)) || {};
        return create(pick || newSourceOf(entries().map((e) => ({ id: e.id, create: capsOf(e.source).create }))), last.where, groupId);
      }
      default: return 'nothing';
    }
    schedule(0);
    return 'done';
  }

  /* ── the model ── */
  function menuItems() {
    const own = [];
    for (const e of entries()) for (const o of capsOf(e.source).own) own.push({ name: `own:${o.id}`, title: o.title, group: '7_own', when: `row && own_${o.id}` });
    return [
      { name: 'openTab', title: 'Open in Tab', group: '1_open', when: 'row && !here && canTab' },
      { name: 'openSidebar', title: 'Open in Sidebar', group: '1_open', when: 'row && !here && canSidebar' },
      { name: 'rename', title: 'Rename', group: '2_edit', when: 'row && renamable' },
      { name: 'color', title: 'Title Color', group: '2_edit', when: 'row', submenu: 'color' },
      { name: 'pin', title: 'Pin', group: '3_pin', when: 'row && !pinned && !archived', rows: 'pinnable', plural: 'Pin {n} Conversations' },
      { name: 'unpin', title: 'Unpin', group: '3_pin', when: 'row && pinned', rows: 'pinned', plural: 'Unpin {n} Conversations' },
      { name: 'newGroupFrom', title: 'New Group from Conversation', group: '4_group', when: 'row && !archived', plural: 'New Group from {n} Conversations', rows: 'groupable' },
      { name: 'addToGroup', title: 'Add to Group', group: '4_group', when: 'row && !archived', submenu: 'group' },
      { name: 'removeFromGroup', title: 'Remove from Group', group: '4_group', when: 'row && grouped', rows: 'grouped', plural: 'Remove {n} Conversations from Group' },
      { name: 'markUnread', title: 'Mark as Unread', group: '5_read', when: 'row && !unread' },
      { name: 'markRead', title: 'Mark as Read', group: '5_read', when: 'row && unread' },
      ...own,
      { name: 'makeTemp', title: 'Make Temporary...', group: '8_archive', when: 'row && tempable', rows: 'tempable', plural: 'Make {n} Conversations Temporary...' },
      { name: 'archive', title: 'Archive', group: '8_archive', when: 'row && !archived', rows: 'archivable', plural: 'Archive {n} Conversations' },
      { name: 'unarchive', title: 'Unarchive', group: '8_archive', when: 'row && archived', rows: 'archived', plural: 'Unarchive {n} Conversations' },
      { name: 'delete', title: 'Delete...', group: '9_delete', when: 'row && archived', rows: 'deletable', plural: 'Delete {n} Conversations...' },
      { name: 'newInGroup', title: 'New Conversation in This Group', group: '1_new', when: 'group && made', submenu: 'agent' },
      { name: 'newGroup', title: 'New Group', group: '1_new', when: 'group' },
      { name: 'renameGroup', title: 'Rename Group', group: '2_group', when: 'group && made' },
      { name: 'moveGroupUp', title: 'Move Up', group: '2_group', when: 'group && made && !first' },
      { name: 'moveGroupDown', title: 'Move Down', group: '2_group', when: 'group && made && !last' },
      { name: 'deleteGroup', title: 'Delete Group', group: '9_delete', when: 'group && made' },
    ];
  }

  /* The hover's words for a row's dot. A red dot is a dialog or a question in the plan, and dotWords() says which. */
  const DOT_WORDS = { red: 'Asked you a question and stopped', redRing: 'Asked you a question and is still working',
    green: 'A turn is running', greenRing: 'Background work is running', '': '' };
  const dotWords = (r, dot) => (dot === 'red' && rules.dialogOf(r) ? 'A dialog waits for you' : DOT_WORDS[dot] || '');

  const supervisorsLine = (r) => {
    if (typeof host.stewards !== 'function') return '';
    let list = [];
    try { list = host.stewards(r.sourceId, r.sessionId); } catch (_) { return ''; }
    if (!Array.isArray(list) || !list.length) return '';
    return supervisorLabel.hoverLine(list, host.language ? host.language() : '');
  };

  /* `per` is what buildModel works out once for the whole model: each source's caps, label and whether it starts
     temporary conversations, and the ids of the groups not deleted. */
  function rowView(r, sectionLabel, depth, per) {
    const src = per.sources.get(r.sourceId) || NO_SOURCE;
    const caps = src.caps;
    const dot = r.detail ? rules.dotOf(r) : '';
    const unread = r.detail && rules.unread(r);
    const why = rules.deleteBlocker(r);
    const span = r.lastActiveAt ? `${age(r.lastActiveAt, now())}` : '';
    const where = [];
    if (r.here) where.push(`Open in this window${look.where.get(r.key) === 'sidebar' ? ', in the sidebar' : ''}`);
    for (const x of r.elsewhere) { where.push(`${x.running ? 'Runs' : 'Open'} in ${x.label}`); for (const d of x.detail) where.push(`  ${d}`); }
    const hover = [`${src.label} · ${sectionLabel}`, `Session ID: ${r.sessionId}`,
      r.createdAt ? `Started ${stampOf(r.createdAt)}` : '', r.lastActiveAt ? `Last active ${stampOf(r.lastActiveAt)}` : '',
      dotWords(r, dot), supervisorsLine(r), ...where, r.worktree ? `Worktree: ${r.worktree}` : '', r.processes ? `Open in ${r.processes} processes at once` : '',
      ...r.badges.map((b) => b.tooltip || b.text), ...r.hover].filter(Boolean);
    return {
      key: r.key, s: r.sourceId, id: r.sessionId, title: withoutMarks(r.title) || '(untitled)', time: span, detail: r.detail, dot, stripe: rules.stripeOf(r),
      color: THEME_COLOR[r.color] || '', pinned: r.pinned, unread, steward: r.steward,
      badges: r.badges, branch: r.branch, worktree: r.worktree, processes: r.processes, depth: depth || 0, hover: hover.join('\n'),
      archived: r.archived, grouped: !!r.group && per.groups.has(r.group),
      here: r.here, elsewhere: r.elsewhere.length > 0, away: awayOf(r.elsewhere), runs: rules.runs(r), needs: rules.passes(r, 'needs'),
      ctx: { row: true, here: r.here, archived: r.archived, pinned: r.pinned, unread, renamable: caps.rename, tempable: r.here && !r.archived && src.temp,
        grouped: !!r.group, canTab: caps.open.includes('tab'), canSidebar: caps.open.includes('sidebar'),
        ...Object.fromEntries(r.actions.map((a) => [`own_${a}`, true])) },
      archivable: !r.archived, pinnable: !r.pinned && !r.archived, groupable: !r.archived, tempable: r.here && !r.archived && src.temp,
      deletable: !why && caps.delete, deleteWhy: why,
    };
  }

  /* The icon at the row's end for where else it is open: 'window' for another VS Code window, 'terminal' for anything
     else (a terminal, a command-line run, a desktop app), '' for nowhere. */
  const awayOf = (places) => (!places.length ? '' : places.some((x) => x.kind === 'vscode') ? 'window' : 'terminal');
  function stampOf(ms) {
    if (!ms) return '?';
    const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /* Background conversations, when shown, go straight under the conversation that started them. */
  function nest(list) {
    const byParent = new Map();
    const keys = new Set(list.map((r) => r.sessionId + '\n' + r.sourceId));
    const top = [];
    for (const r of list) {
      if (r.kind !== 'user' && r.parentId && keys.has(r.parentId + '\n' + r.sourceId)) {
        const k = r.parentId + '\n' + r.sourceId;
        if (!byParent.has(k)) byParent.set(k, []);
        byParent.get(k).push(r);
      } else top.push(r);
    }
    const out = [];
    const walk = (r, depth) => { out.push([r, depth]); for (const c of (byParent.get(r.sessionId + '\n' + r.sourceId) || []).sort((a, b) => a.createdAt - b.createdAt)) walk(c, Math.min(depth + 1, 3)); };
    for (const r of top) walk(r, 0);
    return out;
  }

  function buildModel() {
    const s = settings();
    const visible = [...rows.values()].filter((r) => !r.hidden);
    const groups = store.groups().map((g, i, all) => ({ id: g.id, name: g.name, made: true, first: i === 0, last: i === all.length - 1 }));
    const groupOf = new Map(groups.map((g) => [g.id, g]));
    const per = { groups: new Set(groupOf.keys()),
      sources: new Map(entries().map((e) => [e.id, { caps: capsOf(e.source), label: sources.labelOf(e.source), temp: sources.supports(e.source, 'temporary') }])) };
    const parts = rules.sections(visible, { groups, recent: +s.recentlyClosed || 0, before: placed });
    placed = rules.placesOf(parts);
    const sections = parts.map((p) => ({
      key: p.key, label: p.label, kind: p.key.startsWith('group:') ? 'group' : p.key, groupId: p.groupId || '',
      made: !!p.made, first: !!(groupOf.get(p.groupId) || {}).first, last: !!(groupOf.get(p.groupId) || {}).last,
      rows: (p.key === 'closed' ? p.rows.map((r) => [r, 0]) : nest(p.rows)).map(([r, d]) => Object.assign(rowView(r, p.label, d, per),
        p.key === 'closed' ? { time: `closed ${age(r.closedAt, now())}` } : {})),
    }));
    const srcs = entries().map((e) => { const c = per.sources.get(e.id).caps; return { id: e.id, label: per.sources.get(e.id).label, logo: sources.logoOf(e.source), create: c.create,
      temporary: c.temporary.length > 0, temporaryAt: c.temporary }; });
    const accounts = [];
    for (const e of entries()) {
      const info = accountRaw(e);
      if (info && typeof info === 'object') accounts.push({ id: e.id, label: sources.labelOf(e.source), info: accountOf(info) });
    }
    const last = (host.globalMemento && host.globalMemento.get(LAST_NEW_KEY)) || {};
    return {
      sections, counts: rules.counts(visible), groups: groups.map((g) => ({ id: g.id, name: g.name })), sources: srcs, accounts,
      newSource: newSourceOf(srcs), newWhere: last.where === 'sidebar' ? 'sidebar' : 'tab',
      problems: entries().map((e) => ({ id: e.id, label: sources.labelOf(e.source), text: (lists.get(e.id) || {}).problem || '' })).filter((p) => p.text),
      notices: entries().map((e) => { const n = noticeOf(e); return n ? Object.assign({ id: e.id, label: sources.labelOf(e.source) }, n) : null; }).filter(Boolean),
      front: look.front, restricted: !!(host.trusted && !host.trusted()), menu: menuItems(),
      colors: COLORS.map((name) => ({ name, color: THEME_COLOR[name] })), empty: visible.length === 0,
    };
  }

  /* accountInfo() and sessionsNotice() answer at once. A source that returns a Promise instead gets no part and no
     note. */
  const settled = (v) => {
    if (v && typeof v.then === 'function') { Promise.resolve(v).catch(() => { /* not used */ }); return null; }
    return v;
  };
  function accountRaw(e) {
    const fn = e && sources.optional(e.source, 'accountInfo');
    if (!fn) return null;
    try { return settled(fn({ sessionId: lastFront.get(e.id) || '' })); } catch (_) { return null; }
  }

  function accountOf(info) {
    const rowsOf = (v) => (Array.isArray(v) ? v : []).slice(0, 12).map((r) => ({ label: str(sources.get(r, 'label'), 60), value: str(String(sources.get(r, 'value') ?? ''), 120), tooltip: str(sources.get(r, 'tooltip'), 300) })).filter((r) => r.label);
    return {
      rows: rowsOf(sources.get(info, 'rows')),
      bars: (Array.isArray(sources.get(info, 'bars')) ? sources.get(info, 'bars') : []).slice(0, 4).map((b) => ({ label: str(sources.get(b, 'label'), 60),
        percent: Math.max(0, Math.min(100, Number(sources.get(b, 'percent')) || 0)), resetsAt: moment(sources.get(b, 'resetsAt')), tooltip: str(sources.get(b, 'tooltip'), 300) })).filter((b) => b.label),
      links: (Array.isArray(sources.get(info, 'links')) ? sources.get(info, 'links') : []).slice(0, 3).map((l, i) => ({ i, label: str(sources.get(l, 'label'), 60) })).filter((l) => l.label),
      conversation: sources.get(info, 'conversation') ? { title: str(sources.get(sources.get(info, 'conversation'), 'title'), 120), rows: rowsOf(sources.get(sources.get(info, 'conversation'), 'rows')) } : null,
    };
  }

  /* A source's note above the list (feature 'sessionsNotice'), as { text, actions: [{ i, label }] }, or null. */
  function rawNotice(e) {
    const fn = sources.optional(e.source, 'sessionsNotice');
    if (!fn) return null;
    try { return settled(fn()); } catch (_) { return null; }
  }
  function noticeOf(e) {
    const n = rawNotice(e);
    const text = str(sources.get(n, 'text'), 300).trim();
    if (!text) return null;
    const acts = sources.get(n, 'actions');
    return { text, actions: (Array.isArray(acts) ? acts : []).slice(0, 3).map((a, i) => ({ i, label: str(sources.get(a, 'label'), 40) }))
      .filter((a) => a.label) };
  }
  function noticeAction(sourceId, i) {
    const e = entryOf(sourceId);
    const acts = e ? sources.get(rawNotice(e), 'actions') : null;
    const a = Array.isArray(acts) ? acts[i] : null;
    const command = str(sources.get(a, 'command'), 200);
    if (!command) return;
    const args = sources.get(a, 'arguments');
    Promise.resolve(vscode.commands.executeCommand(command, ...(Array.isArray(args) ? args : []))).catch((err) => say(`session list: ${command}: ${(err && err.message) || err}`));
  }

  function accountLink(sourceId, i) {
    const info = accountRaw(entryOf(sourceId));
    const links = sources.get(info, 'links');
    const l = Array.isArray(links) ? links[i] : null;
    const command = str(sources.get(l, 'command'), 200);
    if (!command) return;
    const args = sources.get(l, 'arguments');
    Promise.resolve(vscode.commands.executeCommand(command, ...(Array.isArray(args) ? args : []))).catch((err) => say(`session list: ${command}: ${(err && err.message) || err}`));
  }

  /* ── refreshing ── */
  let refreshing = null, again = false;
  async function refresh({ relist = false } = {}) {
    if (closed) return;
    if (refreshing) { again = true; return refreshing; }
    refreshing = (async () => {
      const t = now();
      for (const e of entries()) {
        const st = lists.get(e.id);
        if (relist || !st || st.dirty || t - st.at >= relistMs) await listOne(e);
      }
      for (const id of [...lists.keys()]) if (!entries().some((e) => e.id === id)) lists.delete(id);
      const was = look;
      look = lookNow();
      if (look.front) { const [fs0, fid] = JSON.parse(look.front); lastFront.set(fs0, fid); }
      noteClosed(was, look);
      elsewhereByKey = otherWindows(entries().map((e) => ({ sourceId: e.id, planDir: sources.planDirOf(e.source) })), { now: now() });
      build();
      checkTemps(was);
      publishShown(false);
      tellDue();
      tellTemp();
      markSeen();
      placeNew();
      countsValue = rules.counts([...rows.values()].filter((r) => !r.hidden));
      modelValue = null;
      fire();
      sweep().catch((err) => say(`session list: sweep: ${(err && err.message) || err}`));
      deleteDueTemps().catch((err) => say(`session list: deleting temporary conversations: ${(err && err.message) || err}`));
    })();
    try { await refreshing; } finally { refreshing = null; }
    if (again) { again = false; return refresh(); }
  }

  function schedule(ms = 300) {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; refresh().catch((err) => say(`session list: ${(err && err.message) || err}`)); }, ms);
  }

  const subs = [];
  const watch = (e) => {
    const d = sources.listen(e.source, 'onDidChangeSessions', () => { const st = lists.get(e.id); if (st) st.dirty = true; schedule(); });
    if (d) subs.push(d);
    const a = sources.listen(e.source, 'onDidChangeAccountInfo', () => schedule());
    if (a) subs.push(a);
    /* A source reports a tab's conversation once it knows it, which can be after the tab opened, with onDidFocus: the
       tabs are looked at again then rather than at the next tab event or tick. */
    const f = sources.listen(e.source, 'onDidFocus', () => schedule());
    if (f) subs.push(f);
    if (sources.supports(e.source, 'sessionsNotice')) { const n = sources.listen(e.source, 'onDidChangeSessionsNotice', () => schedule()); if (n) subs.push(n); }
    if (sources.supports(e.source, 'sessionClose')) {
      const c = sources.listen(e.source, 'onDidCloseSession', (ev) => {
        const id = sources.get(ev, 'sessionId'), where = sources.get(ev, 'where');
        if (sources.usableId(id)) { remember([keyOf(e.id, id)], () => (where === 'sidebar' ? 'sidebar' : 'tab')); schedule(); }
      });
      if (c) subs.push(c);
    }
  };
  const watched = new Set();
  function attach() { for (const e of entries()) if (!watched.has(e)) { watched.add(e); watch(e); const st = lists.get(e.id); if (st) st.dirty = true; } }
  subs.push(store.onDidChange(() => schedule(30)));
  if (vscode.window.tabGroups && typeof vscode.window.tabGroups.onDidChangeTabs === 'function') subs.push(vscode.window.tabGroups.onDidChangeTabs(() => schedule(50)));

  return {
    refresh: (o) => { attach(); return refresh(o); },
    /* `ms`, when it is a finite number, is how long to wait before the refresh; otherwise the usual debounce. */
    schedule: (ms) => { attach(); schedule(Number.isFinite(ms) ? ms : undefined); },
    model: () => modelValue || (modelValue = buildModel()),
    /* The model's counts, without building the model. */
    counts: () => countsValue || rules.counts([...rows.values()].filter((r) => !r.hidden)),
    onDidChange(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    act, groupAct, create, chooseNew, rename, open: openRow, accountLink, noticeAction, sweep,
    renameGroup: (id, name) => { if (store.renameGroup(id, name)) schedule(0); },
    moveTo: (keys, groupKey) => {
      if (host.trusted && !host.trusted()) return;
      const pairs = keys.filter((k) => rows.has(k) && !rows.get(k).archived).map((k) => JSON.parse(k));
      if (groupKey === 'ungrouped') store.setGroup(pairs, null);
      else if (groupKey.startsWith('group:') && store.groupKnown(groupKey.slice(6))) store.setGroup(pairs, groupKey.slice(6));
      schedule(0);
    },
    /* The page left Delete... out of an archived row's menu. What the list holds for the row now may differ from what
       the page saw. */
    noteNoDelete(items) {
      for (const it of (Array.isArray(items) ? items : []).slice(0, 50)) {
        const r = it && typeof it.key === 'string' ? rows.get(it.key) : null;
        if (!r) continue;
        const e = entryOf(r.sourceId);
        const caps = e ? capsOf(e.source) : { delete: false };
        const given = typeof it.why === 'string' ? it.why.slice(0, 200) : '';
        const why = given || rules.deleteBlocker(r) || (caps.delete ? 'nothing the list holds now' : 'its agent does not delete conversations');
        say(`session list: Delete... left out of the menu of ${r.sourceId} ${r.sessionId}: ${why}; here ${r.here}, open elsewhere ${r.elsewhere.length}, `
          + `activity ${r.activity || 'none'}, running ${r.running === true}, pinned ${!!r.pinned}, detail ${!!r.detail}`);
      }
    },
    wantDetail(keys) {
      for (const e of entries()) {
        const ids = keys.map((k) => rows.get(k)).filter((r) => r && r.sourceId === e.id && !r.detail).map((r) => r.sessionId);
        const fn = sources.get(e.source, 'wantSessionDetail');
        if (ids.length && typeof fn === 'function') { try { fn.call(e.source, ids.slice(0, 200)); } catch (_) { /* the rows keep no dot */ } }
      }
    },
    reopenLast() { const c = closedList().find((x) => !look.here.has(x.k) && rows.has(x.k)); if (c) return openRow(c.k, c.where); return null; },
    /* Rows and their keys, for the find command and the tests. */
    rows: () => [...rows.values()],
    /* What Needs you counts, as of the last build: [{ key, sourceId, sessionId, title, cwd, waitingFor, dialog,
       questions }], frozen. */
    needing: () => needList,
    /* [sourceId, sessionId] of the hidden rows that Needs you would keep. */
    quiet: () => quietList,
    /* Whether the list has a row for that conversation, hidden or not. */
    has: (sourceId, sessionId) => rows.has(keyOf(sourceId, sessionId)),
    /* That row as of the last build, or null. */
    row: (sourceId, sessionId) => rows.get(keyOf(sourceId, sessionId)) || null,
    opensHere: (sourceId, sessionId) => {
      const r = rows.get(keyOf(sourceId, sessionId));
      return !!r && !r.elsewhere.some((x) => x.kind === 'vscode');
    },
    openFor: (sourceId, sessionId) => opening(keyOf(sourceId, sessionId), undefined, true),
    listedElsewhere: (sourceId, sessionId) => {
      if (host.trusted && !host.trusted()) return [];
      const k = keyOf(sourceId, sessionId), others = shownElsewhere();
      return [...others].filter(([, keys]) => keys.has(k)).map(([pk]) => others.labels.get(pk) || pk);
    },
    /* The process ids of the other open windows on this machine whose session list has that conversation. */
    listingWindows: (sourceId, sessionId) => {
      if (host.trusted && !host.trusted()) return [];
      return (shownElsewhere().pids.get(keyOf(sourceId, sessionId)) || []).slice();
    },
    manages: () => !closed && (host.trusted ? host.trusted() : true),
    deletionDue: dueOf,
    onDidChangeDeletionDue(fn) { dueListeners.add(fn); return { dispose: () => dueListeners.delete(fn) }; },
    isTemporary, temporaryIds, addTemporary, keepTemp, deleteTempNow, deleteDueTemps,
    onDidChangeTemporary(fn) { tempListeners.add(fn); return { dispose: () => tempListeners.delete(fn) }; },
    folderChanged() {
      const next = projectOf(folders(), workspaceFile());
      if (next.key === project.key) return;
      store.dispose();
      project = next;
      placed = null;
      store = createStore({ dir: shared('session-list'), key: project.key, label: project.label, now, log: say, writable: () => !host.trusted || host.trusted() });
      subs.push(store.onDidChange(() => schedule(30)));
      watchStore();
      for (const st of lists.values()) st.dirty = true;
      schedule(0);
    },
    store: () => store,
    project: () => project,
    archiveFor,
    renameFor,
    closeFor,
    dispose() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (seenTimer) clearTimeout(seenTimer);
      if (tempTimer) clearTimeout(tempTimer);
      clearInterval(shownTimer);
      if (storeWatch) { try { storeWatch.close(); } catch (_) { /* gone */ } storeWatch = null; }
      try { fs.unlinkSync(shownFile()); } catch (_) { /* never written */ }
      for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
      store.dispose();
    },
  };
}

module.exports = { createSessionList, sessionOf, capsOf, resultsOf, PAGE, MAX_SESSIONS, PAGE_MS, ACTION_MS, RELIST_MS, SWEEP_EVERY_MS, CLOSED_KEY, LAST_NEW_KEY,
  NEW_ORDER, TEMP_SETTLE_MS, TEMP_NEW_MS, TEMP_GONE_MS };
