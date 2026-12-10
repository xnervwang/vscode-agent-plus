// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The views and what keeps them current: the work plan of the conversation in front, the Conversations tree with its
 * status bar entry, and the Answer view with the delivery of answers. From the host part of extension.js in
 * vscode-claude-code-extras bb28f51, with no source built in: every conversation comes from a registered source.
 *
 * Built by src/host.js once something uses this extension. In Restricted Mode they read and draw only: no answer is
 * sent or taken, no icon is written, VS Code's files are left alone.
 */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const sources = require('./sources');
const sessionWindows = require('./session-windows');
const { readPlanAt, closedFileOf, countOpen, countUnknown, doingTitles, MAX_PLAN_BYTES } = require('./workplan');
const { WorkPlanProvider, ageSince, cutTitle } = require('./workplan-view');
const { ConversationsProvider, questionOf, briefOf, briefKey } = require('./conversations-view');
const conversations = require('./conversations');
const conversationsText = require('./conversations-text');
const folders = require('./folders');
const sourceIcons = require('./sourceicons');
const { AnswerView, questionKey } = require('./answer-view');
const answers = require('./answers');
const messages = require('./messages');
const { sharedHome, privateDir } = require('./files');
const attention = require('./attention');
const waitReason = require('./wait-reason');
const windowOpen = require('./window-open');
const planSummary = require('./plan-summary');
const supervisorLabel = require('./supervisor-label');
const { startSessionList } = require('./session-list-host');
const sessionStore = require('./session-store');
const sessionRules = require('./session-rules');
const noticeTime = require('./notice-time');

const CONFIG = 'agentPlus';
const REFRESH_MS = 30000;
/*
 * How often the answers folder is read when nothing has told this window to look. It has to be well under the 15
 * seconds a sender waits (src/answers.js TAKE_MS) or an answer is withdrawn as undelivered while a window that could
 * have delivered it sits waiting for its next turn. fs.watch() is the normal way this window hears about one, and this
 * is what covers the cases where it hears nothing: the server out of inotify watches, the folder removed and made
 * again, a home folder on a network file system, or a file that arrived while no conversation it could go to was open.
 */
const ANSWER_POLL_MS = 2000;
/* The messages folder is also read on this interval, in case fs.watch() misses a change: well under the 15 seconds
   a request waits for a window to take it (shared/plugin/hooks/messaging.py). */
const MESSAGE_POLL_MS = 1000;
/* How long events that each ask for the same redraw are gathered up for. */
const DEBOUNCE_MS = 250;
/* A plan file that does not parse and was written this recently is taken to be half-written rather than broken. */
const WRITING_MS = 2000;
/* How long a pass of the Conversations tree waits for a source's list before drawing that source's previous one, and
   after how long a list still outstanding is shown as a problem. */
const LIST_WAIT_MS = 3000;
const SLOW_MS = 20000;
const ZONE_KEY = 'agentPlus.timeZone';
/* Context key for the pen on the Work plan view's rows (package.json): true while the source of the conversation
   shown can put text in its message box. */
const PREFILL_KEY = 'agentPlus.workPlanCanPrefill';
const PREFILL_WAIT_MS = 10000;
/* How long a source has to answer a close (docs/protocol.md, closeConversation); a later answer counts as uncertain. */
const CLOSE_ANSWER_MS = 20000;
const ROW_TITLE_CHARS = 80;
/* A window shows a few conversations at a time, so the limit is far above what is ever in use. */
const MAX_SUMMARIES = 200;
const MAX_COUNTED = 2000;
const EMPTY_LIST = { list: [], problem: '' };
const NO_CONVERSATIONS = { running: [], stopped: [] };
const foldCase = process.platform === 'win32' || process.platform === 'darwin' ? (s) => s.toLowerCase() : (s) => s;
/* `s` as one line of Markdown that renders as the plain text: runs of white space become one space, and every ASCII
   punctuation mark gets a backslash, which CommonMark allows before any of them, so that no title starts a list, a
   heading, a link, an emphasis or HTML. */
const mdText = (s) => String(s).replace(/\s+/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');

/*
 * `host` is what src/host.js passes: vscode, context, say, registry, trusted(). `opts.home` replaces the shared folder,
 * `opts.limit` is the webview request limit (src/request-limit.js), started once the window is trusted, and
 * `opts.listWaitMs`, `opts.slowMs` and `opts.refreshMs` replace the timings, in tests.
 */
function create(host, opts = {}) {
  const { context, registry, say } = host;
  const trusted = () => host.trusted();
  const listWait = Number.isFinite(opts.listWaitMs) ? opts.listWaitMs : LIST_WAIT_MS;
  const prefillWait = Number.isFinite(opts.prefillWaitMs) ? opts.prefillWaitMs : PREFILL_WAIT_MS;
  const slowAfter = Number.isFinite(opts.slowMs) ? opts.slowMs : SLOW_MS;
  const cfg = () => vscode.workspace.getConfiguration(CONFIG);
  const subs = [];
  const keep = (d) => { if (d) subs.push(d); return d; };
  let closing = false;
  let active = true;
  /* On close each pending timeout's callback runs at once, so no promise waiting on one is left pending. */
  const waits = new Map();
  const after = (fn, ms) => { const t = setTimeout(() => { waits.delete(t); fn(); }, ms); waits.set(t, fn); return t; };
  const cancel = (t) => { clearTimeout(t); waits.delete(t); };

  /* ── The work plan of the conversation in front ── */
  const focus = new sources.Focus();
  /* The front last written to the output channel. Both the deferred draw (drawFocus) and a read of the plans
     (refreshPlans) can move the work plan view to a new front, so both call sayFront(), which writes a line only when
     the front has changed. */
  let saidFront = '(none)';
  const sayFront = () => {
    const now = focus.sourceId ? `${focus.sourceId} ${focus.sessionId || '(no session yet)'}` : '(none)';
    if (now === saidFront) return;
    saidFront = now;
    say('active conversation: ' + now);
  };
  /*
   * Plans are read again for every conversation of this workspace on every pass, and a plan file can be 8 MB. A file
   * whose inode, modification time and size are all what they were last time is taken as unchanged, and its parse is
   * kept.
   * A writer that renames a new file into place gives it a new inode; one that rewrote the file in place within the
   * same millisecond and kept its size exactly would not be noticed, and the refresh command drops the whole cache for
   * that.
   */
  const plans = new Map();
  /* The rows of each plan's archive as last parsed (src/workplan.js archivedRows), so an unchanged archive is not
     parsed again each time its plan is written. Kept while its plan is in `plans`. */
  const archives = new Map();
  /* Each pass of the Conversations tree is numbered and every plan read stamped with it; one not read for two passes
     is let go, so a window open for weeks does not keep every plan it was ever shown. */
  let pass = 0;
  /* Most conversations have no plan file and a session list build asks about every row, so a missing file costs no
     exception, and neither its archive nor the reader looks at it again. */
  const statOf = (file) => { try { return fs.statSync(file, { throwIfNoEntry: false }) || null; } catch (_) { return null; } };
  /* A file event's path and a source's planPath can differ in letter case on a file system that ignores case, for
     example in the drive letter. */
  const sameFile = (a, b) => !!a && !!b && foldCase(path.normalize(a)) === foldCase(path.normalize(b));
  const planFileFor = (sourceId, session) => {
    const source = sourceId && session ? registry.get(sourceId) : null;
    return source ? sources.planFileOf(source, session) || '' : '';
  };
  let viewRead = { sourceId: '', session: '', file: '' };
  /* A setting that turns a source's plans on or off changes what its planPath gives without changing any file, and the
     source reports it only by firing onDidChangeConversations. */
  const planPathMoved = (id) => {
    if (focus.sourceId === id && viewRead.sourceId === id && viewRead.session === focus.sessionId
      && planFileFor(id, focus.sessionId) !== viewRead.file) return [id, focus.sessionId];
    if (!summaryBus.wanted()) return null;
    for (const s of summaries.values()) if (s.sourceId === id && planFileFor(id, s.sessionId) !== (s.file || '')) return [id, s.sessionId];
    return null;
  };
  const planOf = (sourceId, session) => {
    const source = registry.get(sourceId);
    const file = source ? sources.planFileOf(source, session) : '';
    if (!file) return { file: '', plan: null };
    const st = statOf(file);
    if (!st) { plans.delete(file); return { file, plan: null }; }
    /* The rows moved to the archive beside the plan are part of it (src/workplan.js), so a change to that file is one. */
    const ast = statOf(closedFileOf(file));
    const also = ast ? `${ast.ino}:${ast.mtimeMs}:${ast.size}` : '';
    const had = plans.get(file);
    if (had) had.pass = pass;
    if (st && had && had.session === session && had.ino === st.ino && had.mtimeMs === st.mtimeMs && had.size === st.size && had.also === also) {
      return { file, plan: had.plan };
    }
    const plan = readPlanAt(file, session, MAX_PLAN_BYTES, archives);
    /*
     * The protocol asks nothing of how a plan file is written, so a reader can land in the middle of one. A file that
     * does not parse and was written moments ago is being written right now: the plan that last parsed is shown for a
     * little longer rather than a warning row that will be gone by the next pass, and a conversation that has stopped
     * does not drop out of the list and come back. A file that still does not parse after that says so.
     */
    if (plan && plan.error && had && had.plan && !had.plan.error && st && Date.now() - st.mtimeMs < WRITING_MS) {
      rereadAfter(WRITING_MS - (Date.now() - st.mtimeMs) + 50);
      return { file, plan: had.plan };
    }
    if (st) plans.set(file, { session, ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, also, plan, pass });
    else plans.delete(file);
    return { file, plan };
  };
  /* A half-written file shows its last good parse for a moment; since no file event may follow, the file is read again
     once that moment is over. */
  let rereadTimer = 0;
  const rereadAfter = (ms) => {
    if (rereadTimer || closing) return;
    rereadTimer = setTimeout(() => { rereadTimer = 0; refreshPlans(); }, Math.max(0, ms));
  };
  const letGo = () => {
    for (const [file, had] of plans) if (had.pass < pass - 1) plans.delete(file);
    const kept = new Set([...plans.keys()].map(closedFileOf));
    for (const closed of archives.keys()) if (!kept.has(closed)) archives.delete(closed);
  };
  const planMtime = (file) => { const had = plans.get(file); if (had) return had.mtimeMs; const st = statOf(file); return st ? st.mtimeMs : 0; };
  const workplan = new WorkPlanProvider({ read: (session, sourceId) => {
    const { file, plan } = planOf(sourceId, session);
    viewRead = { sourceId, session, file };
    return plan;
  }, waitedFor: (sourceId, sessionId) => waitedFor(sourceId, sessionId),
  text: () => conversationsText.textFor(conversationsText.language(vscode.env.language)) });
  workplan.setScoped(true);
  const view = keep(vscode.window.createTreeView('agentPlus.workPlan', { treeDataProvider: workplan }));
  let viewSays;
  /* The value last given to PREFILL_KEY; null until the first paint, so that one always sets it. */
  let canPrefill = null;
  const paintPlanView = () => {
    const s = focus.sourceId ? registry.get(focus.sourceId) : null;
    const says = s ? sources.labelOf(s) : undefined;
    if (says !== viewSays) { viewSays = says; view.description = says; }
    workplan.setProblem(s ? sources.noticeOf(s) : null);
    const can = !!s && !!focus.sessionId && trusted() && !!sources.optional(s, 'prefill');
    if (can !== canPrefill) {
      canPrefill = can;
      Promise.resolve(vscode.commands.executeCommand('setContext', PREFILL_KEY, can)).catch(() => {});
    }
  };
  /* Badge: the discussing and todo rows of the plan shown. */
  const paintBadge = () => {
    const plan = workplan.shown();
    const n = plan ? countOpen(plan.nodes) : {};
    const open = (n.todo || 0) + (n.discussing || 0);
    view.badge = open ? { value: open, tooltip: `${open} still open in this conversation` } : undefined;
  };
  /* The reader's zone: what the Answer view's page reported, else what a source knows. */
  const readerZone = () => {
    const own = context.globalState && context.globalState.get(ZONE_KEY, '');
    if (own) return own;
    for (const s of registry.all()) { const z = sources.timeZoneOf(s); if (z) return z; }
    return '';
  };
  noticeTime.setReaderZone(readerZone);

  /* ── Conversations ── */
  const conversationsTree = keep(new ConversationsProvider());
  const conversationsView = keep(vscode.window.createTreeView('agentPlus.conversations', { treeDataProvider: conversationsTree }));
  keep(vscode.window.registerFileDecorationProvider(conversationsTree.decorations));
  const conversationsOn = () => cfg().get('conversationsView', true) !== false;
  const conversationsLang = () => conversationsText.language(vscode.env.language);
  const statusEntry = keep(vscode.window.createStatusBarItem('agentPlus.conversations', vscode.StatusBarAlignment.Right, 100));
  statusEntry.name = 'Conversations';
  /* The session list (src/session-list.js). */
  let listed = null;
  const keyOfPair = (c) => `${c.sourceId}\n${c.sessionId}`;
  /*
   * The folder test resolves symbolic links, and it is asked about the folder of every conversation on every pass, so
   * the answers are kept. It is built again, with nothing kept, whenever the workspace folders change; a symbolic link
   * repointed while the window stays open is not noticed.
   */
  let folderKey = null, folderIn = null;
  const folderTestFor = (list) => {
    const key = JSON.stringify(list);
    if (key !== folderKey || !folderIn) { folderKey = key; folderIn = folders.folderTest(list, new Map()); }
    return folderIn;
  };
  /*
   * The conversations that need the user, each once. Those of this window's project are what the session list's Needs
   * you filter keeps as of its last build (src/session-rules.js needsYou), which also takes in the waits other windows
   * report; the list's Needs you count and its badge show that number. The status bar entry and the Conversations view's
   * badge add the conversations of the other projects open on this machine: what the session list of each other window
   * keeps, by that project's own rules (src/attention.js), and the waits any window reports for a conversation that no
   * session list here has and none elsewhere hides. A source that keeps no session list adds, while the Conversations
   * view is on, its conversations there that need the user, and any of its conversations a window reports waiting.
   * [{ key, sourceId, sessionId, title, cwd, waitingFor, dialog, questions, listKey, elsewhere, project }], `listKey` being
   * the session list's key of a row it has, `elsewhere` true for a conversation of another project and `project` that
   * project's name, '' when it is not known.
   */
  const needing = () => {
    const out = new Map();
    for (const r of listed ? listed.needing() : []) out.set(keyOfPair(r), Object.assign({}, r, { key: keyOfPair(r), listKey: r.key, elsewhere: false, project: '' }));
    const outside = (id) => { const s = registry.get(id); return !s || !sources.supports(s, 'sessions'); };
    const tree = conversationsOn() ? conversationsTree.data : NO_CONVERSATIONS;
    for (const c of tree.running.concat(tree.stopped)) {
      if (!c.needs || !outside(c.sourceId) || out.has(keyOfPair(c))) continue;
      const waitingFor = c.activity === 'waiting' ? c.waitingFor || null : null;
      out.set(keyOfPair(c), { key: keyOfPair(c), sourceId: c.sourceId, sessionId: c.sessionId, title: c.title, cwd: c.cwd || '', waitingFor,
        dialog: sessionRules.dialogOf({ activity: c.activity, waitingFor }), questions: c.asksYou ? c.questions.length : 0, elsewhere: false, project: '' });
    }
    const ours = (it) => !!listed && listed.has(it.sourceId, it.sessionId);
    const roots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    const inFolder = folderTestFor(roots);
    const away = needs.elsewhere();
    for (const r of away.rows) {
      if (ours(r) || out.has(keyOfPair(r))) continue;
      out.set(keyOfPair(r), { key: keyOfPair(r), sourceId: r.sourceId, sessionId: r.sessionId, title: r.title, cwd: r.cwd, waitingFor: r.waitingFor,
        dialog: r.dialog, questions: r.questions, elsewhere: true, project: r.project || (r.cwd ? path.basename(r.cwd) : '') });
    }
    /* A window reports no questions with a wait, so those of the plan are read here. */
    const asked = (it) => { const got = planOf(it.sourceId, it.sessionId); return got.plan && !got.plan.error ? folders.planQuestions(got.plan.nodes).length : 0; };
    for (const it of needs.waiting()) {
      if (out.has(keyOfPair(it))) continue;
      if (!outside(it.sourceId) && (ours(it) || away.quiet.has(it.key))) continue;
      const elsewhere = !!it.cwd && !inFolder(it.cwd);
      out.set(keyOfPair(it), { key: keyOfPair(it), sourceId: it.sourceId, sessionId: it.sessionId, title: it.title, cwd: it.cwd || '',
        waitingFor: it.waitingFor || null, dialog: sessionRules.dialogOf(it), questions: asked(it), elsewhere, project: elsewhere && it.cwd ? path.basename(it.cwd) : '' });
    }
    return [...out.values()];
  };
  /* One entry counts the conversations that need the user (needing() above), with the Conversations view's badge
     showing the same number in the same words. It counts conversations, not questions: the plan bar a feature extension
     draws counts the questions of one. With the Conversations view turned off it shows only while some conversation
     needs the user, and a click opens their list rather than the hidden view. */
  /* This runs on every refresh of the notifications, once a second. VS Code passes each assignment to a status bar
     item's text, tooltip and command, its show(), and a tree view's title on to the renderer even when nothing changed,
     so each goes out only when it differs from the last one given. A badge VS Code compares itself. */
  const given = { title: undefined, command: undefined, text: undefined, tooltip: undefined, label: undefined, shown: null };
  const give = (key, value, set) => { if (given[key] === value) return; given[key] = value; set(value); };
  const paintConversations = () => {
    const t = conversationsText.textFor(conversationsTree.lang);
    give('title', t.view, (v) => { conversationsView.title = v; });
    const listedView = conversationsOn();
    const running = conversationsTree.data.running;
    const all = needing();
    const count = all.length;
    conversationsView.badge = count ? { value: count, tooltip: t.status(count) } : undefined;
    if (!active || (!listedView && !count)) { give('shown', false, () => statusEntry.hide()); return; }
    give('command', listedView ? 'agentPlus.showConversations' : 'agentPlus.showAttention', (v) => { statusEntry.command = v; });
    const said = count ? t.status(count) : t.statusIdle(running.length);
    give('text', '$(comment-discussion) ' + said, (v) => { statusEntry.text = v; });
    const group = (head, list, line) => (list.length
      ? [head, ...list.slice(0, 10).map(line), ...(list.length > 10 ? [t.statusMore(list.length - 10)] : [])] : []);
    const why = (it) => { const b = waitReason.brief(it.waitingFor); return b ? ` (${b})` : ''; };
    /* The hover names each conversation once, as the count does, and ends the line of a conversation from another
       project with that project's name. One that waits on its plan's questions is listed with them; one that waits for
       something else is listed with the waiting ones, its questions after what it waits for. */
    const asked = (it) => (it.questions ? ` · ${t.questions(it.questions)}` : '');
    const where = (it) => (it.elsewhere ? ` · ${t.inProject(it.project)}` : '');
    const plain = all.filter((it) => !it.dialog && it.questions > 0);
    const waiting = all.filter((it) => it.dialog || !(it.questions > 0));
    const groups = count ? [group(t.statusAsking, plain, (it) => `${it.title} · ${t.questions(it.questions)}${where(it)}`),
      group(t.statusWaits, waiting, (it) => `${it.title}${why(it)}${asked(it)}${where(it)}`)].filter((g) => g.length) : [];
    /* The hover is Markdown so that each group's heading is bold, and every line goes through mdText(). A screen reader
       gets the same lines as plain text rather than the Markdown source VS Code would read
       out. */
    give('tooltip', count ? [mdText(t.statusWho(count)), ...groups.map(([head, ...lines]) => [`**${mdText(head)}**`, ...lines.map(mdText)].join('  \n'))].join('\n\n')
      : mdText(t.statusTip), (v) => { statusEntry.tooltip = new vscode.MarkdownString(v); });
    give('label', `${said}, ${count ? [t.statusWho(count), ...groups.flat()].join('\n') : t.statusTip}`,
      (v) => { statusEntry.accessibilityInformation = { label: v }; });
    /* The entry keeps the status bar's own colours; its text says when conversations need the user. A warning
       background shouts, and the amber of the plan bar's "to decide" is hard to read on a light or a blue status bar. */
    give('shown', true, () => statusEntry.show());
  };

  /* ── Conversations that need the user, in any window (src/attention.js) ── */
  const windowId = `${Date.now().toString(36)}-${require('crypto').randomBytes(4).toString('hex')}`;
  const shared = (name) => path.join(opts.home || sharedHome(), name);
  const notifySettings = () => ({ enabled: cfg().get('notifications.enabled', true) !== false,
    finished: cfg().get('notifications.finished', true) !== false, waiting: cfg().get('notifications.waiting', true) !== false });
  /* A change in which conversations wait, or for what, goes into the session list at once, and the count is taken from
     the list, so that a row's dot and the count change together. */
  let waitsSaid = '[]';
  const paintAttention = () => {
    const said = JSON.stringify(needs.waiting().map((it) => [it.key, it.waitingFor]).sort());
    if (said !== waitsSaid) { waitsSaid = said; if (listed) listed.schedule(0); }
    paintConversations();
  };
  /* A plain message, since a progress notification can have only one button. Its time is when this window first saw
     the change: for a notice held back while no window had the focus, earlier than the notification itself. */
  const notify = (text, it) => {
    Promise.resolve(noticeTime.infoAt(vscode, it && it.queuedAt, text, 'Open', 'Dismiss'))
      .then((pick) => (pick === 'Open' ? commands.openAttention(it.sourceId, it.sessionId) : undefined))
      .catch((e) => say('attention: ' + ((e && e.message) || e)));
  };
  /* Under a display with no window manager, VS Code reports every window it has focused once as focused from then on.
     A window test therefore sets a global of this process to say whether this window has the focus; it is read only
     when the window was started with AGENT_PLUS_TEST_FOCUS=1. */
  const testFocus = process.env.AGENT_PLUS_TEST_FOCUS === '1';
  const windowFocused = () => {
    if (testFocus && typeof globalThis.__agentPlusTestFocused === 'boolean') return globalThis.__agentPlusTestFocused;
    try { return vscode.window.state.focused === true; } catch (_) { return false; }
  };
  const lookedAt = (it) => {
    const source = registry.get(it.sourceId);
    return !!source && windowFocused() && sources.call(source, 'isFocused', [it.sessionId], false) === true;
  };
  const needs = keep(attention.createAttention({ dir: shared(attention.ATTENTION_DIR), windowId, focused: windowFocused,
    lookedAt, shownHere: (it) => showsHere(it.sourceId, it.sessionId), settings: notifySettings, canWrite: trusted, show: notify,
    paint: paintAttention, several: () => registry.size > 1, log: say,
    warmupMs: Number.isFinite(opts.attentionWarmupMs) ? opts.attentionWarmupMs : attention.WARMUP_MS,
    batchMs: Number.isFinite(opts.attentionBatchMs) ? opts.attentionBatchMs : attention.BATCH_MS }));
  /* This window has nothing on the screen when a source's entry for it says no page has reported in for a while (an
     extension host kept alive after its computer slept, while a new window took over). */
  const OPEN_MS = 2000;
  const drawnFor = new Map();
  const drawnHere = (sourceId, source) => {
    const had = drawnFor.get(sourceId);
    if (had && Date.now() - had.at < OPEN_MS) return had.drawn;
    const drawn = sessionWindows.drawnHere(sources.planDirOf(source));
    drawnFor.set(sourceId, { at: Date.now(), drawn });
    return drawn;
  };
  /* The conversations of each source in this window's tabs, worked out once per synchronous run and dropped on the next
     microtask: once a second, the attention refresh asks about all the conversations the windows report. */
  let tabSessions = null;
  const inTabs = (sourceId, source) => {
    if (!tabSessions) { tabSessions = new Map(); queueMicrotask(() => { tabSessions = null; }); }
    let ids = tabSessions.get(sourceId);
    if (!ids) {
      ids = new Set();
      for (const g of (vscode.window.tabGroups || {}).all || []) {
        for (const t of g.tabs || []) { const id = sources.call(source, 'sessionForTab', [t], null); if (typeof id === 'string') ids.add(id); }
      }
      tabSessions.set(sourceId, ids);
    }
    return ids;
  };
  const showsHere = (sourceId, sessionId) => {
    const source = registry.get(sourceId);
    if (!source) return false;
    if (!drawnHere(sourceId, source)) return false;
    if (sources.call(source, 'isFocused', [sessionId], false) === true) return true;
    const shows = sources.optional(source, 'shows');
    if (shows) { try { if (shows(sessionId) === true) return true; } catch (_) { /* not shown */ } }
    return inTabs(sourceId, source).has(sessionId);
  };
  const revealHere = async (sourceId, sessionId, row) => {
    const source = registry.get(sourceId);
    if (!source) return false;
    try { return (await sources.call(source, 'reveal', [sessionId, row], false)) === true; } catch (_) { return false; }
  };
  const answerReadyMs = Number.isFinite(opts.answerReadyMs) ? opts.answerReadyMs : windowOpen.READY_MS;
  const answerReadyEvery = Number.isFinite(opts.answerReadyEvery) ? opts.answerReadyEvery : 250;
  const opener = keep(windowOpen.createWindowOpen({ dir: shared(windowOpen.OPEN_DIR), windowId, here: showsHere, reveal: revealHere,
    front: () => windowOpen.bringToFront(vscode, say), log: say, waitMs: Number.isFinite(opts.openWaitMs) ? opts.openWaitMs : windowOpen.WAIT_MS,
    canPrepare: (sourceId, sessionId) => opensForAnswer(sourceId, sessionId) && !leavesAnswer(sourceId, sessionId),
    prepare: (sourceId, sessionId, row) => readyHere(sourceId, sessionId, row), readyMs: answerReadyMs,
    canClose: (sourceId, sessionId) => trusted() && !closing && showsHere(sourceId, sessionId),
    close: (sourceId, sessionId, confirmed) => closeHere(sourceId, sessionId, confirmed),
    closeMs: Number.isFinite(opts.closeWaitMs) ? opts.closeWaitMs : windowOpen.CLOSE_MS }));
  /* ── An answer to a conversation that is not running ── */
  const canTake = (sourceId, sessionId) => {
    const source = registry.get(sourceId);
    return !!source && sources.call(source, 'canDeliver', [sessionId], false) === true;
  };
  const opensForAnswer = (sourceId, sessionId) => trusted() && !closing && !!registry.get(sourceId)
    && (showsHere(sourceId, sessionId) || (!!listed && listed.opensHere(sourceId, sessionId)));
  /* A source's page stops reporting in both cases: when this window has nothing on the screen, and when its user
     closed the page. So a window whose page has been silent still takes another window's request for an answer,
     unless a window that lists the conversation in its session list got a message from its page more recently, or
     has written no `pageAt` yet: that window is then the one on the screen, as after the computer slept and a new
     window took over. */
  const leavesAnswer = (sourceId, sessionId) => {
    const source = registry.get(sourceId);
    if (!source || !listed || drawnHere(sourceId, source)) return false;
    return sessionWindows.seenLater(sources.planDirOf(source), listed.listingWindows(sourceId, sessionId));
  };
  /*
   * Opens the conversation in this window, revealing it where this window shows it already, and with `ready` waits until
   * it can take messages. Resolves { ready, reason, opened, shown }: `opened` once it is open here, `shown` when it was
   * before this call. `what` names what is to be sent, for the reason given when it cannot take messages in time.
   */
  const openHereFor = async (sourceId, sessionId, row, ready, what = 'answer') => {
    const no = (reason, opened = false, shown = false) => ({ ready: false, reason, opened, shown });
    if (closing || !trusted() || !registry.get(sourceId)) return no('the window that was going to open it no longer can');
    const shown = showsHere(sourceId, sessionId);
    if (shown) { if (!canTake(sourceId, sessionId)) await revealHere(sourceId, sessionId, row); }
    else if (listed && listed.opensHere(sourceId, sessionId)) {
      const r = await listed.openFor(sourceId, sessionId);
      if (r.outcome !== 'done' && r.outcome !== 'here') return no(`it could not be opened: ${r.reason || r.outcome}`);
    } else return no('the window that was going to open it no longer can');
    if (!ready) return { ready: canTake(sourceId, sessionId), reason: '', opened: true, shown };
    const end = Date.now() + answerReadyMs;
    while (!canTake(sourceId, sessionId)) {
      if (closing) return no('the window opening it closed before it could take messages', true, shown);
      if (Date.now() >= end) {
        return no(`it opened but could not take messages within ${Math.round(answerReadyMs / 1000)} seconds; send the ${what} again once it has loaded`, true, shown);
      }
      await new Promise((r) => after(r, answerReadyEvery));
    }
    return { ready: true, reason: '', opened: true, shown };
  };
  /* For an answer: a conversation that can take messages here already is left as it is. */
  const readyHere = (sourceId, sessionId, row) => (registry.get(sourceId) && !closing && trusted() && canTake(sourceId, sessionId)
    ? Promise.resolve({ ready: true, reason: '', opened: true, shown: showsHere(sourceId, sessionId) })
    : openHereFor(sourceId, sessionId, row, true));

  /* ── Closing and reopening a conversation for another extension (docs/protocol.md) ── */
  /* What a conversation as its source listed it is doing that a close would cut short, or ''. */
  const busyOf = (c) => {
    if (!c || c.running === false) return '';
    const a = sources.ACTIVITIES.includes(c.activity) ? c.activity : sources.activityOfState(c.state);
    return a === 'working' ? 'it is working' : a === 'background' ? 'it is running background work' : a === 'waiting' ? 'it is waiting for an answer' : '';
  };
  const CLOSE_OUTCOMES = ['closed', 'busy', 'notShown', 'refused', 'failed', 'uncertain'];
  const closeAnswerMs = Number.isFinite(opts.closeAnswerMs) ? opts.closeAnswerMs : CLOSE_ANSWER_MS;
  /* In the window that shows the conversation: the source's list is read again, a conversation still at work is closed
     only when `confirmed`, and the source closes its tab. */
  const closeHere = async (sourceId, sessionId, confirmed) => {
    const entry = registry.entry(sourceId);
    if (closing || !trusted() || !entry || !listed) return { outcome: 'failed', reason: 'the window that was going to close it no longer can' };
    await Promise.race([ask(entry), new Promise((r) => after(r, listWait))]).catch(() => {});
    const busy = busyOf(listedBy(entry, sessionId) || listed.row(sourceId, sessionId));
    if (busy && !confirmed) return { outcome: 'busy', reason: busy };
    let late = 0;
    const r = await Promise.race([listed.closeFor(sourceId, sessionId),
      new Promise((resolve) => { late = after(() => resolve(null), closeAnswerMs); })]);
    cancel(late);
    say(`close ${sourceId}/${sessionId}${confirmed ? ' (confirmed)' : ''}: ${r ? r.outcome : 'no answer'}${r && r.reason ? ' (' + r.reason + ')' : ''}`);
    if (!r) return { outcome: 'uncertain', reason: `${sources.labelOf(entry.source)} did not answer within ${Math.round(closeAnswerMs / 1000)} seconds` };
    return { outcome: r.outcome === 'done' ? 'closed' : r.outcome === 'refused' ? 'refused' : 'failed', reason: r.outcome === 'done' ? '' : r.reason };
  };
  /* Why no window took a close request: no window shows the conversation, or, as far as its source's window entries
     say, the one that does runs an earlier Agent Plus. */
  const nobodyCloses = (sourceId, sessionId) => (typeof host.shownAnywhere === 'function' && host.shownAnywhere(sourceId, sessionId)
    ? 'a VS Code window shows it but did not take the request; it may run an older Agent Plus, so reload that window'
    : 'no VS Code window on this machine shows it');
  /* closeConversation({ sourceId, sessionId, confirmed }). Never rejects. */
  const closeConversation = async (target) => {
    const end = (outcome, reason) => Object.freeze({ outcome: CLOSE_OUTCOMES.includes(outcome) ? outcome : 'failed', reason: String(reason || '').slice(0, 300) });
    try {
      const sourceId = sources.get(target, 'sourceId'), sessionId = sources.get(target, 'sessionId');
      if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return end('refused', 'the target has no usable sourceId and sessionId');
      const confirmed = sources.get(target, 'confirmed') === true;
      if (closing) return end('refused', 'this window is closing');
      if (!trusted()) return end('refused', 'Agent Plus closes nothing in Restricted Mode');
      if (showsHere(sourceId, sessionId)) { const r = await closeHere(sourceId, sessionId, confirmed); return end(r.outcome, r.reason); }
      const got = await opener.closeElsewhere({ sourceId, sessionId, confirmed });
      if (!got.taken) return end('notShown', nobodyCloses(sourceId, sessionId));
      return end(got.outcome, got.reason);
    } catch (e) { return end('failed', String((e && e.message) || e)); }
  };
  /*
   * resumeConversation({ sourceId, sessionId, text, title, cwd }). Opens it in this window when this window may (Opening
   * here, docs/protocol.md), else asks the window that can, and sends `text` once it can take messages. Never rejects.
   */
  const resumeConversation = async (target) => {
    const end = (outcome, reason, opened) => Object.freeze({ outcome, reason: String(reason || '').slice(0, 300), opened: opened === true });
    try {
      const sourceId = sources.get(target, 'sourceId'), sessionId = sources.get(target, 'sessionId'), text = sources.get(target, 'text');
      if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return end('refused', 'the target has no usable sourceId and sessionId');
      if (text !== undefined && text !== null && (typeof text !== 'string' || text.length > answers.MAX_MESSAGE)) {
        return end('refused', `the text is not a string of at most ${answers.MAX_MESSAGE} characters`);
      }
      const words = typeof text === 'string' && text.trim() ? text : '';
      if (closing) return end('refused', 'this window is closing');
      if (!trusted()) return end('refused', 'Agent Plus opens nothing in Restricted Mode');
      const SHOWN = 'a VS Code window shows it already; send it a message instead';
      if (showsHere(sourceId, sessionId)) return end('alreadyOpen', SHOWN);
      const str = (k) => { const v = sources.get(target, k); return typeof v === 'string' ? v : ''; };
      const row = { title: str('title'), cwd: str('cwd') };
      let r;
      if (opensForAnswer(sourceId, sessionId)) r = await openHereFor(sourceId, sessionId, row, !!words, 'message');
      else {
        r = await opener.prepareElsewhere(Object.assign({ sourceId, sessionId }, row));
        if (!r.taken) return end('notOpened', nobodyOpens({ sourceId, sessionId }, 'ask again'));
      }
      if (r.shown) return end('alreadyOpen', SHOWN);
      const opened = r.opened === true || r.ready === true;
      say(`resume ${sourceId}/${sessionId}: ${opened ? 'opened' : 'not opened'}${r.reason ? ' (' + r.reason + ')' : ''}`);
      if (!opened) return end('notOpened', r.reason);
      if (!words) return end('opened', '', true);
      if (!r.ready) return end('notReceived', r.reason, true);
      const sent = await deliver({ sourceId, sessionId, text: words });
      return end(sent.outcome, sent.reason, true);
    } catch (e) { return end('failed', String((e && e.message) || e), false); }
  };
  /* Opens a conversation from wherever the user is: through the source's own open() when it has one, else in this
     window or the window that shows it. Says so when no window has it. */
  const openAnywhere = async (target) => {
    const source = registry.get(target.sourceId);
    if (!source) return 'nowhere';
    const row = { title: String(target.title || ''), cwd: String(target.cwd || '') };
    let r;
    if (typeof sources.get(source, 'open') === 'function') {
      try { r = await sources.call(source, 'open', [target.sessionId, row], 'nowhere'); } catch (_) { r = 'nowhere'; }
    } else r = await opener.open(Object.assign({}, target, row));
    if (r !== 'nowhere') return r;
    const text = `"${row.title || target.sessionId}" is not open in any VS Code window on this machine.`;
    const openHere = sources.optional(source, 'openHere');
    if (!openHere) { noticeTime.info(vscode, text); return r; }
    const go = 'Open it here';
    Promise.resolve(noticeTime.info(vscode, text, go))
      .then((pick) => (pick === go ? openHere(target.sessionId, row) : undefined))
      .catch((e) => say('open: ' + ((e && e.message) || e)));
    return r;
  };
  /* ── The session list ── */
  /* Brings forward the window that shows a conversation, without opening it here when none does. */
  const openElsewhere = async (target) => {
    const source = registry.get(target.sourceId);
    if (!source) return 'nowhere';
    const row = { title: String(target.title || ''), cwd: String(target.cwd || '') };
    try {
      if (typeof sources.get(source, 'open') === 'function') return await sources.call(source, 'open', [target.sessionId, row], 'nowhere');
      return await opener.open(Object.assign({}, target, row), { elsewhere: true });
    } catch (e) { say('open: ' + ((e && e.message) || e)); return 'nowhere'; }
  };
  const waitsElsewhere = () => {
    const by = new Map();
    for (const x of needs.waitingElsewhere()) if (!by.has(keyOfPair(x))) by.set(keyOfPair(x), { waitingFor: x.waitingFor || null });
    return (sourceId, sessionId) => by.get(keyOfPair({ sourceId, sessionId })) || null;
  };
  const sessionList = startSessionList({ vscode, context, registry, say, trusted, shared, planOf, waits: waitsElsewhere, openElsewhere,
    stewards: (sourceId, sessionId) => stewardsFor(sourceId, sessionId) }, opts.sessionList || {});
  keep(sessionList);
  listed = sessionList.list;
  /* After each build, what the list counts and hides goes into this window's attention file (setNeeds). */
  keep(listed.onDidChange(() => {
    needs.setNeeds({ project: listed.project().label, rows: listed.needing(), quiet: listed.quiet() });
    paintConversations();
  }));

  let attentionLists = [];
  const listAll = async (entry, fallback) => {
    const kept = { list: fallback, askedAt: (entry.list && entry.list.lastAskedAt) || 0 };
    if (typeof sources.get(entry.source, 'listAllConversations') !== 'function') return kept;
    const askedAt = Date.now();
    try {
      const got = sources.conversations(await Promise.race([sources.call(entry.source, 'listAllConversations', [], []),
        new Promise((r) => after(() => r(null), listWait))]));
      return got ? { list: got, askedAt } : kept;
    } catch (_) { return kept; }
  };
  /* A question put after the user last wrote makes a conversation wait for them in every window, so the plan of each
     running conversation whose source gives lastUserAt is read here, whichever folder it is in. */
  const withQuestions = (sourceId, list) => list.map((c) => (c.running && c.lastUserAt > 0
    ? conversations.withPlan(c, planOf(sourceId, c.sessionId).plan) : c));
  /* The list given to a dependent extension that links to conversations (src/host.js): each source's machine-wide list
     and this window's, each conversation once, with the title colour the user gave it in any project's session list,
     and `supervises: true` when its source lists 'supervise' in the features read on that pass. Listeners hear of a
     change only when a conversation comes, goes, or changes its title, folder, colour or `supervises`. */
  const everyone = host.everyone || { wanted: () => false, set() {} };
  let everyoneKey = JSON.stringify([]);
  const publishEveryone = (gathered) => {
    const out = [], seen = new Set();
    let colors = new Map();
    try { colors = sessionStore.colorsIn(shared(sessionStore.STORE_DIR)); } catch (_) { /* listed without colours */ }
    for (const { entry, list, all } of gathered) {
      const label = sources.labelOf(entry.source);
      const supervises = sources.supports(entry.source, 'supervise');
      for (const c of all.concat(list)) {
        const key = entry.id + '\n' + c.sessionId;
        if (seen.has(key)) continue;
        seen.add(key);
        const color = colors.get(sessionStore.keyOf(entry.id, c.sessionId));
        out.push(Object.assign({ sourceId: entry.id, label, sessionId: c.sessionId, title: c.title, steward: c.steward, cwd: c.cwd,
          lastActiveAt: c.lastActiveAt }, color ? { color } : {}, supervises ? { supervises: true } : {}));
      }
    }
    const key = JSON.stringify(out.map((c) => [c.sourceId, c.sessionId, c.title, c.cwd, c.color || '', c.supervises === true]));
    everyone.set(out, key !== everyoneKey);
    everyoneKey = key;
  };
  /* After each list pass: what every source lists. A source's listAllConversations() is asked only while the
     notifications or a dependent extension listening for every conversation want the whole machine; otherwise this
     window's own lists serve. Either way the result goes into this window's attention file, notifications on or off:
     the status bars of the other windows count what it reports, and whether to show a notification is decided in
     src/attention.js. */
  const publishAttention = async (pairs) => {
    const wide = notifySettings().enabled || everyone.wanted(), linking = everyone.wanted();
    const gathered = await Promise.all(pairs.map(async ({ entry, list }) => {
      const got = wide ? await listAll(entry, list) : { list, askedAt: (entry.list && entry.list.lastAskedAt) || 0 };
      return { entry, list, all: got.list, askedAt: got.askedAt };
    }));
    if (closing) return;
    if (linking) publishEveryone(gathered.filter((g) => registry.has(g.entry)));
    if (summaries.size && summaryBus.wanted()) {
      const pairs = [], seen = new Set();
      for (const { entry, list, all } of gathered) {
        for (const c of all.concat(list)) {
          const k = summaryKey(entry.id, c.sessionId);
          if (seen.has(k) || pairs.length >= MAX_COUNTED) continue;
          seen.add(k);
          pairs.push([entry.id, c.sessionId, c.title]);
        }
      }
      countedPairs = pairs;
      if (passManaged()) recheckSummaries();
    }
    attentionLists = gathered.map(({ entry, all, askedAt }) => ({ sourceId: entry.id, label: sources.labelOf(entry.source),
      conversations: withQuestions(entry.id, all), askedAt }));
    needs.publish(attentionLists);
    needs.refresh();
  };
  const attentionTick = setInterval(() => {
    try { needs.refresh(); } catch (e) { say('attention: ' + ((e && e.message) || e)); }
    opener.take().catch((e) => say('open: ' + ((e && e.message) || e)));
  }, Number.isFinite(opts.attentionMs) ? opts.attentionMs : 1000);
  keep({ dispose: () => clearInterval(attentionTick) });
  /* What was kept while no window had the focus is shown the moment this window gets it. */
  if (typeof vscode.window.onDidChangeWindowState === 'function') {
    keep(vscode.window.onDidChangeWindowState(() => { try { needs.refresh(); } catch (e) { say('attention: ' + ((e && e.message) || e)); } }));
  }

  /* Each source's list is asked for when it registers, when it fires onDidChangeConversations, on the tick and on a
     folder or settings change. A pass waits LIST_WAIT_MS for it and otherwise draws its previous list; a list that
     arrives later triggers one repaint from the cached lists, which asks no source. A call still outstanding is never
     abandoned: no other call goes to that source until it settles, however long it takes, and after SLOW_MS the tree
     says it is still waiting. */
  let convBusy = false, convAgain = null;
  const said = (e) => {
    const m = sources.get(e, 'message');
    if (typeof m === 'string' && m) return m;
    try { return String(e); } catch (_) { return 'it failed'; }
  };
  /* Never rejects: a failing source must not stop the other sources' lists from being drawn. */
  const listOf = (source) => {
    let answer;
    try { answer = Promise.resolve(sources.call(source, 'listConversations', [], [])); } catch (e) { answer = Promise.reject(e); }
    return answer.then((got) => {
      const problem = sources.get(got, 'problem');
      return { list: sources.conversations(got), problem: typeof problem === 'string' ? problem.slice(0, 500) : '' };
    }, (e) => ({ list: [], problem: said(e) })).catch(() => ({ list: [], problem: 'its list could not be read' }));
  };
  const listState = (entry) => entry.list
    || (entry.list = { last: null, pending: null, askNext: true, askAgain: false, repaint: false, slow: false });
  const ask = (entry) => {
    const st = listState(entry);
    if (st.pending) { st.askAgain = true; return st.pending; }
    st.askNext = false;
    st.slow = false;
    st.askedAt = Date.now();
    const asked = st.askedAt;
    let asking = null;
    const slowTimer = after(() => {
      if (st.pending !== asking || closing) return;
      st.slow = true;
      refreshConversations(false, true);
    }, slowAfter);
    asking = listOf(entry.source).then((r) => {
      cancel(slowTimer);
      if (st.pending === asking) st.pending = null;
      st.slow = false;
      if (closing || !registry.has(entry)) return r;
      st.last = r;
      st.lastAskedAt = asked;
      /* No sooner than the debounce after this list was asked for: a source that reports a change from inside every
         list it gives would otherwise be listed again the moment each list settles, for as long as the window is open.
         A list that took longer than that is followed at once. */
      if (st.askAgain) {
        st.askAgain = false; st.repaint = false; st.askNext = true;
        const left = soon - (Date.now() - st.askedAt);
        if (left > 0) convAfter(left); else refreshConversations(false);
      }
      else if (st.repaint) { st.repaint = false; refreshConversations(false, true); }
      return r;
    });
    st.pending = asking;
    return asking;
  };
  const listFor = (entry, cachedOnly) => {
    const st = listState(entry);
    if (cachedOnly || !st.askNext || st.pending) {
      if (st.pending && !cachedOnly) st.repaint = true;
      return Promise.resolve(st.last || EMPTY_LIST);
    }
    const asking = ask(entry);
    return new Promise((resolve) => {
      let done = false;
      const timer = after(() => { if (done) return; done = true; st.repaint = true; resolve(st.last || EMPTY_LIST); }, listWait);
      asking.then((r) => { if (done) return; done = true; cancel(timer); resolve(r); });
    });
  };
  const askAll = () => { for (const entry of registry.list()) listState(entry).askNext = true; };
  const rowIcons = new Map(), rowIconUris = new Map();
  const iconsDir = () => path.join(context.globalStorageUri.fsPath, 'conversation-icons');
  const rowIcon = (source, activity) => {
    if (!trusted()) return undefined;
    const logo = sources.logoOf(source);
    if (!logo) return undefined;
    const files = sourceIcons.iconsFor(logo, activity, iconsDir(), rowIcons);
    if (!files) return undefined;
    const uri = (f) => { if (!rowIconUris.has(f)) rowIconUris.set(f, vscode.Uri.file(f)); return rowIconUris.get(f); };
    return { light: uri(files.light), dark: uri(files.dark) };
  };
  const refreshConversations = async (askAgain, cachedOnly = false) => {
    if (closing) return;
    if (askAgain) askAll();
    if (convBusy) { convAgain = convAgain === null ? !!cachedOnly : convAgain && !!cachedOnly; return; }
    convBusy = true;
    try {
      if (!conversationsOn()) {
        conversationsTree.set(NO_CONVERSATIONS, '', conversationsLang());
        paintConversations();
        /* With the view off, the notifications and the session list read plans, so this is a pass too: plans read in
           neither it nor the one before are let go. */
        pass++;
        const asked = registry.list();
        const got = await Promise.all(asked.map((entry) => listFor(entry, cachedOnly)));
        if (!closing) await publishAttention(asked.map((entry, i) => ({ entry, list: got[i].list })).filter((x) => registry.has(x.entry)));
        letGo();
        return;
      }
      const asked = registry.list();
      const got = await Promise.all(asked.map((entry) => listFor(entry, cachedOnly)));
      if (closing) return;
      publishAttention(asked.map((entry, i) => ({ entry, list: got[i].list })).filter((x) => registry.has(x.entry)))
        .catch((e) => say('attention: ' + ((e && e.message) || e)));
      const roots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
      const lists = [], problems = [];
      const inFolder = folderTestFor(roots);
      asked.forEach((entry, i) => {
        if (!registry.has(entry)) return;
        lists.push({ sourceId: entry.id, conversations: got[i].list });
        if (got[i].problem) problems.push([entry.source, got[i].problem]);
        if (listState(entry).slow) problems.push([entry.source, `it has not listed its conversations for ${Math.round(slowAfter / 1000)} seconds; still waiting`]);
      });
      const several = registry.size > 1;
      pass++;
      const data = conversations.assemble({ lists, folders: roots, planOf, modified: planMtime, inFolder });
      letGo();
      for (const c of data.running.concat(data.stopped)) {
        const source = registry.get(c.sourceId);
        c.source = { id: c.sourceId, label: sources.labelOf(source) || c.sourceId };
        c.briefs = sources.supports(source, 'brief');
        if (several) { try { const icon = rowIcon(source, c.dot || ''); if (icon) c.icon = icon; } catch (_) { /* the row keeps the plain dot */ } }
      }
      const problem = problems.map(([source, what]) => (several ? sources.labelOf(source) + ': ' + what : what)).join('\n');
      conversationsTree.set(data, problem, conversationsLang());
      answerView.setLanguage(conversationsLang());
      /* The question on screen is only as good as the last pass: the row it is on may have been reworded, finished, or
         its conversation stopped. */
      answerView.revise((key) => questionNow(data, key));
      answerView.prune((key) => questionNow(data, key));
      answerView.reviseBrief((key) => briefNow(data, key));
      if (courier) courier.recall((sent) => stillAsked(data, sent.target));
      paintConversations();
    } catch (e) {
      say('conversations: ' + ((e && e.message) || e));
    } finally {
      convBusy = false;
      if (convAgain !== null && !closing) { const cached = convAgain; convAgain = null; refreshConversations(false, cached); }
    }
  };

  /* The question named `key` as the latest list has it, or null when no row is asking it any more. A question the
     Answer view was given whose conversation the list leaves out is read from its plan, and stays open to an answer
     while its row still asks it. */
  const questionNow = (data, key) => {
    for (const c of data.running.concat(data.stopped)) {
      for (const q of c.questions) if (questionKey(c.sourceId, c.sessionId, q.row) === key) return questionOf(c, q);
    }
    const aside = asideQuestions.get(key);
    if (!aside) return null;
    const c = conversationOf(aside.sourceId, aside.sessionId, aside);
    const q = c && c.questions.find((x) => x.row === aside.row);
    return q ? questionOf(c, q) : null;
  };

  /* The last 50 questions given to the Answer view, by key, each with the title and folder its conversation had
     then. */
  const asideQuestions = new Map();
  const remember = (q) => {
    const key = questionKey(q.sourceId, q.sessionId, q.row);
    const open = q.open || {};
    asideQuestions.delete(key);
    asideQuestions.set(key, { sourceId: q.sourceId, sessionId: q.sessionId, row: q.row,
      title: String(open.title || q.conversation || ''), cwd: String(open.cwd || '') });
    while (asideQuestions.size > 50) asideQuestions.delete(asideQuestions.keys().next().value);
  };
  /*
   * One conversation in the shape the Conversations view gives it, with its questions and `doing` rows, from its plan
   * as it is now and its source's last list. The list alone will not do for a plan bar: it may be older than the plan,
   * or leave the conversation out for being outside this window's folders. A conversation its source has not listed
   * counts as not running, under the title and folder in `known` when given. Null when the source is not registered.
   */
  const listedBy = (entry, sessionId) => {
    const st = listState(entry);
    return ((st.last && st.last.list) || []).find((x) => x.sessionId === sessionId) || null;
  };
  const conversationOf = (sourceId, sessionId, known = {}) => {
    const entry = registry.entry(sourceId);
    if (!entry) return null;
    const raw = listedBy(entry, sessionId) || { sessionId, cwd: known.cwd || '', title: known.title || '', state: 'idle', running: false };
    const { plan, file } = planOf(sourceId, sessionId);
    return Object.assign(conversations.entry(raw, plan, !!file), { sourceId });
  };

  /* A conversation that a plan row waits for (`awaits` in src/workplan.js), as this window's sources list it now:
     { title, doing }, or null when none of them lists it. */
  const waitedFor = (sourceId, sessionId) => {
    const entry = registry.entry(sourceId);
    const listed = entry ? listedBy(entry, sessionId) : null;
    if (!listed) return null;
    const { plan } = planOf(sourceId, sessionId);
    return { title: String(listed.title || ''), doing: plan && !plan.error ? doingTitles(plan.nodes) : [] };
  };

  /* The conversation whose brief is named `key`, as the latest list has it, or null when it is not in the list. */
  const briefNow = (data, key) => {
    const c = data.running.concat(data.stopped).find((x) => briefKey(x.sourceId, x.sessionId) === key);
    return c ? briefOf(c) : null;
  };

  /*
   * Whether the row an answer was written for still asks what it was answering. True whenever the latest pass cannot
   * tell: its conversation is not in the list (a source whose list failed this pass) or its plan did not parse.
   */
  const stillAsked = (data, target) => {
    if (!target) return true;
    const c = data.running.concat(data.stopped).find((x) => x.sourceId === target.sourceId && x.sessionId === target.sessionId);
    if (!c || !c.hasPlan) return true;
    const q = c.questions.find((x) => x.row === target.row);
    return !!q && (q.question || '') === target.question;
  };

  /*
   * `touched` is the [sourceId, sessionId] of each plan file that changed, or null when the change could be anywhere.
   * The window's tick passes an empty list, because the session list has its own timer, and its refresh reads each plan
   * through planOf.
   */
  const refreshPlans = (touched = null) => {
    if (closing) return;
    workplan.setTimeZone(readerZone());
    const moved = workplan.setFocus(focus.sessionId, focus.sourceId);
    sayFront();
    conversationsTree.setFront(focus.sourceId, focus.sessionId);
    paintPlanView();
    if (workplan.refresh() || moved) paintBadge();
    recheckSummaries();
    refreshConversations(false);
    /* A question added to or answered in a plan can change the list's dots. */
    if (listed && (!touched || touched.some(([sourceId, sessionId]) => listed.has(sourceId, sessionId)))) listed.schedule(0);
  };

  /*
   * ── Plan summaries (planSummary in docs/protocol.md) ──
   *
   * Whenever the plans are read again (a plan folder changed, the tick, a source registered or went) and something
   * listens, each summary asked for is worked out again from the same cached parse, and a listener hears
   * { sourceId, sessionId } for each that changed.
   */
  const summaryBus = host.planSummaries || { wanted: () => false, fire() {} };
  const summaries = new Map();
  const summaryKey = (sourceId, sessionId) => keyOf(sourceId) + '/' + keyOf(sessionId);
  const keyOf = (v) => sources.keyPart(v);
  const stewardsFor = (sourceId, sessionId) => {
    try { return typeof host.stewardsOf === 'function' ? host.stewardsOf(sourceId, sessionId) : []; } catch (e) { say('supervisors: ' + ((e && e.message) || e)); return []; }
  };
  const listedFor = (sourceId, sessionId) => {
    try { return typeof host.managedBy === 'function' ? host.managedBy(sourceId, sessionId) : null; } catch (e) { say('supervisors: ' + ((e && e.message) || e)); return null; }
  };
  const openFor = (sourceId, sessionId) => {
    try { return typeof host.shownAnywhere === 'function' && host.shownAnywhere(sourceId, sessionId) === true; } catch (_) { return false; }
  };
  let managed = new Map(), countedPairs = [];
  const passManaged = () => {
    const next = supervisorLabel.managedFromPass(countedPairs, stewardsFor, summaryKey);
    const changed = next.size !== managed.size || [...next].some(([k, m]) => JSON.stringify(m) !== JSON.stringify(managed.get(k)));
    managed = next;
    return changed;
  };
  const managedNow = (sourceId, sessionId) => {
    const listed = listedFor(sourceId, sessionId);
    if (listed) return listed;
    const m = managed.get(summaryKey(sourceId, sessionId));
    const withOpen = (list) => list.map((c) => Object.assign({}, c, { open: openFor(c.sourceId, c.sessionId) }));
    return m ? { leads: withOpen(m.leads), observes: withOpen(m.observes) } : null;
  };
  const summaryNow = (sourceId, sessionId) => {
    if (!registry.get(sourceId)) return null;
    const s = planSummary.summarize(planOf(sourceId, sessionId).plan, { waitedFor });
    const sup = s && supervisorLabel.summaryPart(stewardsFor(sourceId, sessionId), managedNow(sourceId, sessionId), { sourceId, sessionId });
    return sup ? Object.assign({}, s, { supervisors: sup }) : s;
  };
  const freeze = (v) => {
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) freeze(v[k]); Object.freeze(v); }
    return v;
  };
  const summaryFor = (sourceId, sessionId) => {
    if (closing || !sources.usableId(sourceId) || !sources.usableId(sessionId)) return null;
    const now = summaryNow(sourceId, sessionId);
    const key = summaryKey(sourceId, sessionId);
    summaries.delete(key);
    summaries.set(key, { sourceId, sessionId, last: now, file: planFileFor(sourceId, sessionId) });
    while (summaries.size > MAX_SUMMARIES) summaries.delete(summaries.keys().next().value);
    return now ? freeze(JSON.parse(JSON.stringify(now))) : null;
  };
  if (typeof host.onStewards === 'function') {
    keep(host.onStewards(() => {
      if (closing) return;
      passManaged();
      recheckSummaries();
      if (listed) listed.schedule();
    }));
  }
  function recheckSummaries() {
    if (closing || !summaries.size || !summaryBus.wanted()) return;
    for (const s of summaries.values()) {
      s.file = planFileFor(s.sourceId, s.sessionId);
      let now = null;
      try { now = summaryNow(s.sourceId, s.sessionId); } catch (e) { say('plan summary: ' + ((e && e.message) || e)); continue; }
      if (planSummary.same(now, s.last)) continue;
      s.last = now;
      summaryBus.fire(Object.freeze({ sourceId: s.sourceId, sessionId: s.sessionId }));
    }
  }
  /*
   * One write of one plan file arrives as several create and change events, and a source that keeps its conversation
   * list current can fire onDidChangeConversations as fast as it likes. Each pass reads the plan file of every
   * conversation of this workspace, on the extension host thread the Claude Code and Codex panels share, so the events
   * are gathered up first and the work is done once.
   */
  const soon = Number.isFinite(opts.debounceMs) ? opts.debounceMs : DEBOUNCE_MS;
  let plansTimer = 0, convTimer = 0;
  /* The plans the gathered events were about, for refreshPlans; null once one of them named no file. */
  let plansTouched = [];
  const plansSoon = (pair) => {
    if (closing) return;
    if (!pair) plansTouched = null;
    else if (plansTouched) plansTouched.push(pair);
    if (plansTimer) return;
    plansTimer = setTimeout(() => { plansTimer = 0; const touched = plansTouched; plansTouched = []; refreshPlans(touched); }, soon);
  };
  const convAfter = (ms) => {
    if (closing || convTimer) return;
    convTimer = setTimeout(() => { convTimer = 0; refreshConversations(false); }, ms);
  };
  const convSoon = () => convAfter(soon);

  /* ── Answers ── */
  const answersDir = () => path.join(opts.home || sharedHome(), 'answers');
  const localClock = (ms) => {
    const zone = readerZone() || undefined;
    try { return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone }); }
    catch (_) { return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  };
  const answerView = new AnswerView({
    age: (since) => ageSince(since),
    clock: localClock,
    open: (target) => commands.openConversation(target),
    onTimeZone: (zone) => {
      if (!zone || !context.globalState || context.globalState.get(ZONE_KEY, '') === zone) return;
      Promise.resolve(context.globalState.update(ZONE_KEY, zone)).catch(() => {});
      if (workplan.setTimeZone(zone)) workplan.refresh();
    },
    send: (q, text) => {
      if (!trusted()) { answerView.setRestricted(true); return; }
      if (!q.running && !canTake(q.sourceId, q.sessionId)) { answerStopped(q, text).catch((e) => say('answer: ' + ((e && e.message) || e))); return; }
      sendAnswer(q, text);
    },
  });
  const sendAnswer = (q, text, ticket) => {
    try {
      const c = courierNow();
      if (!c) throw new Error('no answer folder');
      const body = answers.message(q.row, q.question, text);
      if (ticket === undefined) ticket = answerView.begin(q.key);
      else answerView.setState(q.key, { kind: 'waiting' }, ticket);
      const target = { sourceId: q.sourceId, sessionId: q.sessionId, row: q.row, question: q.question || '' };
      c.send({ sourceId: q.sourceId, sessionId: q.sessionId, row: q.row, text: body }, { key: q.key, ticket, target });
    } catch (e) {
      say('answer: ' + ((e && e.message) || e));
      Promise.resolve(vscode.env.clipboard.writeText(answers.message(q.row, q.question, text))).catch(() => {});
      answerView.setState(q.key, { kind: 'error' }, ticket);
    }
  };
  /* `again` says what to do once the reader has done what the reason asks. */
  const nobodyOpens = (q, again = 'send the answer again') => {
    const labels = listed ? listed.listedElsewhere(q.sourceId, q.sessionId) : [];
    if (labels.length) {
      return `the VS Code window of ${labels.map((l) => `"${l}"`).join(', ')} lists it but did not answer; it may run an older Agent Plus, `
        + `so reload that window and ${again}`;
    }
    return `no VS Code window on this machine has its project open; open the folder it was started in, then ${again}`;
  };
  const answerStopped = async (q, text) => {
    const ticket = answerView.begin(q.key, 'opening');
    const row = { title: String((q.open && q.open.title) || q.conversation || ''), cwd: String((q.open && q.open.cwd) || '') };
    let r;
    try {
      if (opensForAnswer(q.sourceId, q.sessionId)) r = await readyHere(q.sourceId, q.sessionId, row);
      else {
        const got = await opener.prepareElsewhere(Object.assign({ sourceId: q.sourceId, sessionId: q.sessionId }, row));
        r = got.taken ? got : { ready: false, reason: nobodyOpens(q) };
      }
    } catch (e) { r = { ready: false, reason: String((e && e.message) || e).slice(0, 200) }; }
    if (closing || !answerView.holds(q.key, ticket)) return;
    if (r.ready) {
      const now = questionNow(conversationsTree.data, q.key);
      if (!now || (now.question || '') !== (q.question || '')) r = { ready: false, reason: 'its row stopped asking that question while the conversation was opening' };
    }
    say(`answer to ${q.sourceId}/${q.sessionId} row ${q.row}: ${r.ready ? 'opened, sending' : 'not sent (' + r.reason + ')'}`);
    if (r.ready) { sendAnswer(q, text, ticket); return; }
    Promise.resolve(vscode.env.clipboard.writeText(answers.message(q.row, q.question, text))).catch(() => {});
    answerView.setState(q.key, { kind: 'notReceived', reason: r.reason }, ticket);
  };
  answerView.setLanguage(conversationsLang());
  answerView.setRestricted(!trusted());
  keep(vscode.window.registerWebviewViewProvider('agentPlus.answer', answerView, { webviewOptions: { retainContextWhenHidden: true } }));

  /* Created only once a source is registered and the window is trusted, which is also when the folder is made. */
  let courier = null, answersWatch = null, answersSoon = 0, answersPoll = 0;
  /* deliver() calls waiting for their outcome. */
  const deliveries = new Set();
  const answerPollMs = Number.isFinite(opts.answerPollMs) ? opts.answerPollMs : ANSWER_POLL_MS;
  const delivery = answers.throughSources((id) => registry.get(id));
  const pumpSoon = () => {
    if (answersSoon || !courier) return;
    answersSoon = setTimeout(() => {
      answersSoon = 0;
      try { if (courier) courier.pump(); } catch (e) { say('answer: ' + ((e && e.message) || e)); }
    }, 50);
  };
  /* Whether any registered source could take an answer at all. canDeliver() needs a conversation to ask about, so this
     is as close as this window can get without one: no source that can be handed an answer, nothing to poll for. */
  const mayDeliver = () => {
    for (const s of registry.all()) if (typeof sources.get(s, 'deliverAnswer') === 'function') return true;
    return false;
  };
  const dropWatch = () => {
    if (!answersWatch) return;
    try { answersWatch.close(); } catch (_) { /* closed already */ }
    answersWatch = null;
  };
  const watchAnswers = (dir) => {
    dropWatch();
    try {
      const w = fs.watch(dir, pumpSoon);
      answersWatch = w;
      /* A watcher that errors is gone for good; the poll makes a new one. */
      w.on('error', () => { if (answersWatch === w) dropWatch(); });
    } catch (e) { say('answer folder: ' + ((e && e.message) || e)); }
  };
  const pollAnswers = () => {
    if (closing || !courier) return;
    if (!answersWatch) {
      try { require('./files').privateDir(answersDir()); } catch (_) { /* tried again next time */ }
      watchAnswers(answersDir());
    }
    try { courier.pump(); } catch (e) { say('answer: ' + ((e && e.message) || e)); }
  };
  /* The interval also runs while a deliver() call waits, so that a watcher that stopped working cannot hold its
     outcome back until the last check. */
  const tuneAnswerPoll = () => {
    const want = !!courier && !closing && (mayDeliver() || deliveries.size > 0);
    if (want && !answersPoll) answersPoll = setInterval(pollAnswers, answerPollMs);
    else if (!want && answersPoll) { clearInterval(answersPoll); answersPoll = 0; }
  };
  const courierNow = () => {
    if (courier) return courier;
    if (closing || !trusted() || !registry.size) return null;
    const dir = answersDir();
    courier = new answers.Courier({
      dir,
      canShow: delivery.canShow,
      hand: delivery.hand,
      claiming: () => trusted() && !closing,
      finish: (sent, result) => {
        if (sent.delivery) { sent.delivery.resolve(result); return; }
        if (result.closing) return;
        /* One taken back because its row asks something else is not shown in the view, which has moved on to the new
           question with the draft still in the box, so nothing is put on the clipboard behind the reader's back. */
        if (result.outcome === 'notReceived' && !result.recalled) Promise.resolve(vscode.env.clipboard.writeText(sent.text)).catch(() => {});
        answerView.setState(sent.key, { kind: result.outcome, reason: result.reason || '' }, sent.ticket);
        say(`answer ${sent.id}: ${result.outcome}${result.reason ? ' (' + result.reason + ')' : ''}`);
      },
    });
    try {
      require('./files').privateDir(dir);
      courier.sweep();
      watchAnswers(dir);
    } catch (e) { say('answer folder: ' + ((e && e.message) || e)); }
    tuneAnswerPoll();
    return courier;
  };
  /*
   * A message from a dependent extension into a conversation (deliver in docs/protocol.md). Never rejects.
   */
  /*
   * answerDraft({ sourceId, sessionId, row, text, from }) (docs/protocol.md): a supervisor's suggested answer to the
   * question on that row becomes its draft in this window's Answer view, which opens on that question. Nothing is sent.
   */
  const answerDraft = async (target) => {
    const end = (outcome, reason) => Object.freeze({ outcome, reason: reason || '' });
    try {
      const sourceId = sources.get(target, 'sourceId'), sessionId = sources.get(target, 'sessionId');
      const row = sources.get(target, 'row'), text = sources.get(target, 'text'), from = sources.get(target, 'from');
      if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return end('notReceived', 'the target has no usable sourceId and sessionId');
      if (typeof row !== 'string' || !/^\d+(\.\d+)*$/.test(row)) return end('notReceived', 'the row must be a number such as 3 or 2.1');
      if (typeof text !== 'string' || !text.trim() || text.length > answers.MAX_MESSAGE) {
        return end('notReceived', `there is no text, or it is longer than ${answers.MAX_MESSAGE} characters`);
      }
      if (closing) return end('notReceived', 'this window is closing');
      if (!trusted()) return end('notReceived', 'Agent Plus takes no answers in Restricted Mode');
      const entry = registry.entry(sourceId);
      if (!entry) return end('notAsked', 'no extension in this window lists that conversation');
      if (!listedBy(entry, sessionId)) await Promise.race([ask(entry), new Promise((r) => after(r, listWait))]).catch(() => {});
      const c = conversationOf(sourceId, sessionId);
      const q = c && c.questions.find((x) => x.row === row);
      if (!q) return end('notAsked', `row ${row} of that conversation's plan is not waiting for the user's answer`);
      const question = questionOf(c, q);
      remember(question);
      const r = answerView.suggest(question, text, typeof from === 'string' ? from.slice(0, 200) : '');
      if (r.outcome === 'drafted') answerView.show(question);
      say(`suggested answer for row ${row} of ${sourceId}/${sessionId}: ${r.outcome}${r.reason ? ' (' + r.reason + ')' : ''}`);
      return end(r.outcome, r.reason);
    } catch (e) {
      return end('notReceived', String((e && e.message) || e).slice(0, 200));
    }
  };

  const deliver = (target, { message = false } = {}) => new Promise((resolve) => {
    const end = (outcome, reason) => resolve(Object.freeze({ outcome, reason: reason || '' }));
    try {
      const sourceId = sources.get(target, 'sourceId'), sessionId = sources.get(target, 'sessionId'), text = sources.get(target, 'text');
      if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) { end('notReceived', 'the target has no usable sourceId and sessionId'); return; }
      if (typeof text !== 'string' || !text.trim() || text.length > answers.MAX_MESSAGE) {
        end('notReceived', `there is no text, or it is longer than ${answers.MAX_MESSAGE} characters`);
        return;
      }
      if (closing) { end('notReceived', 'this window is closing'); return; }
      if (!trusted()) { end('notReceived', 'Agent Plus sends nothing in Restricted Mode'); return; }
      const c = courierNow();
      if (!c) { end('notReceived', 'the answers folder cannot be used in this window'); return; }
      const pending = {
        resolve: (r) => {
          if (!deliveries.delete(pending)) return;
          tuneAnswerPoll();
          const o = answers.deliveryOutcome(r);
          say(`message for ${sourceId}: ${o.outcome}${o.reason ? ' (' + o.reason + ')' : ''}`);
          end(o.outcome, o.reason);
        },
      };
      deliveries.add(pending);
      try { c.send(Object.assign({ sourceId, sessionId, text }, message ? { message: true } : {}), { delivery: pending }); }
      catch (e) {
        deliveries.delete(pending);
        end('notReceived', 'the message could not be written: ' + String((e && e.message) || e).slice(0, 160));
        return;
      }
      tuneAnswerPoll();
    } catch (e) {
      end('notReceived', String((e && e.message) || e).slice(0, 200));
    }
  });

  /* ── Messages between conversations (src/messages.js) ── */
  /* Made once the window is trusted and a source that lists 'messages' is registered. While both hold, the folder is
     read when it changes and every MESSAGE_POLL_MS. */
  let mailbox = null, mailWatch = null, mailPoll = 0, mailSoon = 0;
  const mailPollMs = Number.isFinite(opts.messagePollMs) ? opts.messagePollMs : MESSAGE_POLL_MS;
  const mailHome = () => opts.home || sharedHome();
  const maxInARow = () => {
    const v = cfg().get('messages.maxInARow', messages.DEFAULT_MAX);
    return Number.isInteger(v) && v >= 1 ? v : messages.DEFAULT_MAX;
  };
  const takesMessages = () => registry.all().some((s) => sources.supports(s, 'messages'));
  /* Every conversation this window knows of on this machine: its sources' lists, the machine-wide ones among them, and
     what every window writes in its attention file. `open` when a window shows it. */
  const messageIndex = () => {
    const out = new Map();
    const add = (sourceId, label, c, here) => {
      const key = keyOfPair({ sourceId, sessionId: c.sessionId });
      const it = out.get(key) || { sourceId, sessionId: c.sessionId, title: '', label: '', open: false, running: false, lastActiveAt: 0, lastUserAt: 0 };
      if (!it.title && typeof c.title === 'string') it.title = c.title;
      if (!it.label && label) it.label = label;
      it.open = it.open || here === true;
      it.running = it.running || c.running !== false;
      it.lastActiveAt = Math.max(it.lastActiveAt, Number(c.lastActiveAt) || 0);
      it.lastUserAt = Math.max(it.lastUserAt, Number(c.lastUserAt) || 0);
      out.set(key, it);
    };
    for (const l of attentionLists) for (const c of l.conversations || []) add(l.sourceId, l.label, c, false);
    for (const entry of registry.list()) for (const c of (listState(entry).last || EMPTY_LIST).list) add(entry.id, sources.labelOf(entry.source), c, false);
    for (const it of needs.all()) add(it.sourceId, it.source, it, it.here);
    for (const it of out.values()) if (!it.open && showsHere(it.sourceId, it.sessionId)) it.open = true;
    return [...out.values()];
  };
  const pumpMail = () => { try { if (mailbox) mailbox.pump(); } catch (e) { say('message: ' + ((e && e.message) || e)); } };
  const mailSoonly = () => {
    if (mailSoon || !mailbox) return;
    mailSoon = setTimeout(() => { mailSoon = 0; pumpMail(); }, 50);
  };
  const dropMailWatch = () => { if (!mailWatch) return; try { mailWatch.close(); } catch (_) { /* closed already */ } mailWatch = null; };
  const watchMail = () => {
    dropMailWatch();
    try {
      const w = fs.watch(mailbox.dir, mailSoonly);
      mailWatch = w;
      w.on('error', () => { if (mailWatch === w) dropMailWatch(); });
    } catch (e) { say('messages folder: ' + ((e && e.message) || e)); }
  };
  const sayMax = () => {
    if (!mailbox) return;
    messages.writeMax(mailHome(), maxInARow()).catch((e) => say('messages: the limit could not be written: ' + ((e && e.message) || e)));
  };
  const tuneMail = () => {
    const want = !closing && trusted() && takesMessages();
    if (want && !mailbox) {
      mailbox = messages.createMessages({ home: mailHome(), registry, deliver: (t) => deliver(t, { message: true }), index: messageIndex,
        showsSender: showsHere, max: maxInARow, claiming: () => trusted() && !closing, say,
        claimLaterMs: opts.messageClaimLaterMs, verifyMs: opts.messageVerifyMs });
      try { privateDir(mailbox.dir); mailbox.sweep(); } catch (e) { say('messages folder: ' + ((e && e.message) || e)); }
      sayMax();
    }
    if (want && !mailPoll) {
      mailPoll = setInterval(() => {
        if (!mailWatch && mailbox) { try { privateDir(mailbox.dir); } catch (_) { /* tried again next time */ } watchMail(); }
        pumpMail();
      }, mailPollMs);
      if (mailbox) { watchMail(); pumpMail(); }
    } else if (!want && mailPoll) { clearInterval(mailPoll); mailPoll = 0; dropMailWatch(); }
  };

  /* ── Which conversation is in front ── */
  /* Focus can change inside another extension's message handler, so the redraw is deferred to read no file there.
     `focus` is updated at once, so the deferred redraw shows the latest signal. */
  let drawTimer = 0;
  const drawFocus = () => {
    if (closing) return;
    paintPlanView();
    conversationsTree.setFront(focus.sourceId, focus.sessionId);
    const moved = workplan.setFocus(focus.sessionId, focus.sourceId);
    sayFront();
    if (!moved) return;
    workplan.refresh();
    paintBadge();
  };
  const showFocus = () => {
    if (closing || drawTimer) return;
    drawTimer = setTimeout(() => { drawTimer = 0; drawFocus(); }, 0);
  };
  const claimTab = (again) => {
    const groups = vscode.window.tabGroups;
    const group = groups && groups.activeTabGroup;
    if (focus.claim(group ? group.activeTab : undefined, registry.list(), again)) showFocus();
  };
  {
    const groups = vscode.window.tabGroups;
    for (const name of ['onDidChangeTabs', 'onDidChangeTabGroups']) {
      if (groups && typeof groups[name] === 'function') keep(groups[name](() => claimTab(false)));
    }
  }

  /* ── Sources coming and going ── */
  const changed = (e) => {
    /* A source that registers late is offered the tab already in front even when another source has the focus: that
       tab may be its own, opened before its extension had finished starting, and nothing else would offer it again
       until the reader switched tabs and back. */
    let again = !focus.sourceId || !!e.added;
    if (e.removed && focus.drop(e.removed)) { showFocus(); again = true; }
    if (again) claimTab(true);
    if (e.added) listState(e.entry).askNext = true;
    paintPlanView();
    recheckSummaries();
    refreshConversations(false);
    if (e.added) { courierNow(); pumpSoon(); }
    tuneAnswerPoll();
    tuneMail();
  };
  const attach = (entry) => {
    const { id, source } = entry;
    const hold = (d) => { if (d) entry.subs.push(d); };
    /* A focus report is taken a moment later, and only if the source still says that conversation is in front: the
       report can describe a moment that has already passed. */
    hold(sources.listen(source, 'onDidFocus', (e) => {
      if (!registry.has(entry)) return;
      const sessionId = sources.get(e, 'sessionId');
      if (sessionId !== undefined && sessionId !== '' && !sources.usableId(sessionId)) return;
      /* The tab in front is offered round again first. A source fires this when a tab that answered '' has a
         conversation at last, and there may be no tab event to go with it. The report is taken after, so a source
         reporting a conversation of its own that is not in a tab still has the last word. */
      claimTab(true);
      const mine = focus.mark();
      after(() => {
        if (closing || !registry.has(entry)) return;
        /* The reader has switched tabs since this report was made, and that is the later signal. */
        if (focus.newerThan(mine)) return;
        if (sessionId && typeof sources.get(source, 'isFocused') === 'function'
          && sources.call(source, 'isFocused', [sessionId], false) !== true) return;
        if (focus.report(id, sessionId || '')) showFocus();
      }, 0);
      /* A conversation coming to the front is the usual reason this window can now deliver an answer that arrived
         while it could not. */
      pumpSoon();
    }));
    hold(sources.listen(source, 'onDidChangeConversations', () => {
      if (!registry.has(entry)) return;
      const st = listState(entry);
      if (st.pending) st.askAgain = true; else st.askNext = true;
      const moved = planPathMoved(id);
      if (moved) plansSoon(moved);
      convSoon();
      pumpSoon();
    }));
    hold(sources.listen(source, 'onDidChangePlanNotice', () => { if (registry.has(entry)) paintPlanView(); }));
    /*
     * The plan directory itself is the base and the pattern has no path separator in it. A pattern that has one, as
     * `<directory>/*.json` relative to the parent would, makes VS Code watch the base recursively
     * (extHostFileSystemEventService.ts ensureWatching turns `recursive` on for a pattern containing GLOB_SPLIT, which
     * is '/'), and the parent of a plan directory is a conversation store holding a transcript per conversation. A
     * directory that does not exist yet is not a reason to watch the parent: a non-recursive request for a missing path
     * is suspended and polled until it appears, then resumed (baseWatcher.ts suspendWatchRequest). Watchers outside the
     * workspace are not guaranteed to fire at all, which is what the tick is for.
     */
    const dir = sources.planDirOf(source);
    /*
     * A plan folder can also hold files its source rewrites every few seconds, such as a supervisor table, so only an
     * event for a plan file starts a pass: one planOf has already read, or the planPath of a conversation this window
     * shows, taking the file's name as its session id. A planPath that joins any id onto the folder would take a
     * supervisor table for the plan of a conversation of that name. An event that names no file could be about
     * anything.
     */
    const shown = (sessionId) => (focus.sourceId === id && focus.sessionId === sessionId)
      || (!!listed && listed.has(id, sessionId)) || summaries.has(summaryKey(id, sessionId))
      || conversationsTree.data.running.concat(conversationsTree.data.stopped).some((c) => c.sourceId === id && c.sessionId === sessionId);
    const planEvent = (uri) => {
      const file = uri && uri.fsPath;
      if (!file) { plansSoon(null); return; }
      for (const [known, had] of plans) if (sameFile(known, file)) { plansSoon([id, had.session]); return; }
      const sessionId = path.basename(file, '.json');
      if (sources.usableId(sessionId) && shown(sessionId) && sameFile(sources.planFileOf(source, sessionId), file)) plansSoon([id, sessionId]);
    };
    if (dir) {
      try {
        const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '*.json'));
        watcher.onDidCreate(planEvent);
        watcher.onDidChange(planEvent);
        watcher.onDidDelete(planEvent);
        hold(watcher);
      } catch (e) { say('work plan watcher not available: ' + ((e && e.message) || e)); }
    }
    changed({ added: id, entry });
    sessionList.attach(entry);
  };
  const detach = (entry) => { changed({ removed: entry.id, entry }); sessionList.detach(entry); };

  /* ── Commands, called through src/host.js ── */
  /* The two ids of a plan bar command's argument, or null when either is unusable. */
  const targetOf = (v) => {
    const sourceId = sources.get(v, 'sourceId'), sessionId = sources.get(v, 'sessionId');
    return sources.usableId(sourceId) && sources.usableId(sessionId) ? { sourceId, sessionId } : null;
  };
  const commands = {
    refreshWorkPlan: () => { plans.clear(); archives.clear(); workplan.signature = ''; refreshPlans(); refreshConversations(true); },
    openWorkPlanFile: async (element) => {
      const file = (element && element.plan && element.plan.file) || (workplan.shown() && workplan.shown().file);
      if (!file) { noticeTime.info(vscode, 'The conversation in front has no work plan.'); return; }
      await vscode.window.showTextDocument(vscode.Uri.file(file));
    },
    /* Modal, because the description is the thing being read. It shows the whole description, which is bounded where it
       is read in (src/workplan.js). A row that waits for another conversation or another row of the plan has a button
       for it: a dialog can hold buttons and no links. */
    showWorkPlanDetail: async (row) => {
      if (!row) return;
      const t = conversationsText.textFor(conversationsLang());
      const head = [[row.state, row.note].filter(Boolean).join(' · ')];
      const a = row.awaits && typeof row.awaits === 'object' ? row.awaits : null;
      if (a && a.words) head.push(a.words);
      if (a && a.kind === 'session' && Array.isArray(a.doing) && a.doing.length) head.push(t.awaitsDoing(a.doing));
      if (a && a.kind === 'session' && a.gone) head.push(t.awaitsGone);
      if (row.question) head.push('Question: ' + row.question);
      if (row.times) head.push(row.times);
      if (row.path && row.path.length) head.push('in: ' + row.path.join(' › '));
      if (row.children) head.push(row.children + ' of its own to finish first');
      if (row.unknown) head.push('This version of Agent Plus does not know this state.');
      const body = row.detail || 'No description was written for this one.';
      const go = !a ? '' : a.kind === 'row' ? t.openRow(a.row) : t.openConversation(cutTitle(a.title || a.sessionId));
      const pick = await vscode.window.showInformationMessage(row.title, { modal: true, detail: head.concat(['', body]).join('\n') },
        ...(go ? [go] : []));
      if (!go || pick !== go) return;
      if (a.kind === 'session') {
        await commands.openConversation({ sourceId: a.sourceId, sessionId: a.sessionId, title: a.title });
        return;
      }
      await commands.showWorkPlanOf({ sourceId: a.sourceId, sessionId: a.sessionId, row: a.row });
      const next = workplan.detailOf(workplan.elementAt(a.row));
      if (next) await commands.showWorkPlanDetail(next);
    },
    writeAboutRow: async (element) => {
      const node = element && element.node;
      if (!node || typeof element.num !== 'string') return;
      const t = conversationsText.textFor(conversationsLang());
      const title = String(node.title || '');
      const text = t.aboutRow(element.num, title.length > ROW_TITLE_CHARS ? title.slice(0, ROW_TITLE_CHARS - 1) + '\u2026' : title);
      const source = workplan.source ? registry.get(workplan.source) : null;
      const r = !trusted() ? { outcome: 'notReceived', reason: t.prefillRestricted }
        : source && sources.usableId(workplan.focus)
          ? await sources.prefill(source, workplan.focus, text, prefillWait) : { outcome: 'notReceived', reason: t.prefillNone };
      if (r.outcome === 'drafted') return;
      let copied = true;
      try { await vscode.env.clipboard.writeText(text); } catch (_) { copied = false; }
      if (!copied) { noticeTime.info(vscode, t.prefillLost(r.outcome === 'uncertain' ? '' : r.reason || t.prefillNone, text)); return; }
      noticeTime.info(vscode, r.outcome === 'uncertain' ? t.prefillUnsure : t.prefillCopied(r.reason || t.prefillNone));
    },
    answerQuestion: async (q) => {
      if (!q) return;
      if (q.sessionId && q.row) remember(q);
      answerView.show(q);
      await vscode.commands.executeCommand('agentPlus.answer.focus');
    },
    showBrief: async (b) => {
      if (!b) return;
      answerView.showBrief(b);
      await vscode.commands.executeCommand('agentPlus.answer.focus');
    },
    /* The arrow on a conversation's row, which VS Code hands the tree element. */
    goToConversation: (element) => {
      const c = element && element.c;
      if (!c) return undefined;
      return commands.openConversation({ sourceId: (c.source && c.source.id) || c.sourceId || '', sessionId: c.sessionId, cwd: c.cwd, title: c.title });
    },
    showConversations: () => vscode.commands.executeCommand('agentPlus.conversations.focus'),
    /* A row of the Conversations view opens through openAnywhere, so a conversation in another window comes to the front
       there. */
    openConversation: async (target) => {
      if (!target || !target.sessionId || !registry.get(target.sourceId)) return;
      await openAnywhere({ sourceId: target.sourceId, sessionId: target.sessionId,
        title: typeof target.title === 'string' ? target.title : '', cwd: typeof target.cwd === 'string' ? target.cwd : '' });
    },
    openAttention: async (sourceId, sessionId) => {
      if (typeof sourceId !== 'string' || typeof sessionId !== 'string') return;
      const it = needs.items().find((x) => x.sourceId === sourceId && x.sessionId === sessionId) || {};
      await openAnywhere({ sourceId, sessionId, title: it.title, cwd: it.cwd });
    },
    /* The work plan view moves to that conversation, as a focus report would move it, and comes into view; the next tab
       change moves it on as usual. */
    showWorkPlanOf: async (target) => {
      const t = targetOf(target);
      if (!t || !registry.get(t.sourceId)) return;
      focus.mark();
      const row = sources.get(target, 'row');
      const moved = focus.set(t.sourceId, t.sessionId);
      /* With a row to select, the view is redrawn here rather than on the next tick: the row is looked up in the plan
         the view draws. */
      if (moved && typeof row === 'string') { if (drawTimer) { clearTimeout(drawTimer); drawTimer = 0; } drawFocus(); } else if (moved) showFocus();
      await vscode.commands.executeCommand('agentPlus.workPlan.focus');
      if (typeof row !== 'string' || typeof view.reveal !== 'function') return;
      workplan.refresh();
      const el = workplan.elementAt(row);
      if (el) await Promise.resolve(view.reveal(el, { select: true, focus: true, expand: true })).catch((e) => say('reveal: ' + ((e && e.message) || e)));
    },
    /* For the questions part of a plan bar: shows the first question of that conversation's plan in the Answer view,
       in the order the Conversations view lists them. */
    answerQuestionOf: async (target) => {
      const t = targetOf(target);
      if (!t) return;
      /* The source's last list may be older than the conversation. Ask the source once more, waiting as long as a pass
         of the Conversations view waits for a list. */
      const entry = registry.entry(t.sourceId);
      if (entry && !listedBy(entry, t.sessionId)) {
        await Promise.race([ask(entry), new Promise((r) => after(r, listWait))]).catch(() => {});
      }
      const c = conversationOf(t.sourceId, t.sessionId);
      const row = sources.get(target, 'row');
      const q = c && ((typeof row === 'string' && c.questions.find((x) => x.row === row)) || c.questions[0]);
      if (!q) { noticeTime.info(vscode, 'That conversation\'s plan has no question waiting for your answer.'); return; }
      await commands.answerQuestion(questionOf(c, q));
    },
    /* The conversations the status bar counts, then those that stopped with a reply not read yet. */
    showAttention: async () => {
      const t = conversationsText.textFor(conversationsLang());
      const counted = needing();
      const seen = new Set(counted.map((it) => it.key));
      const finished = needs.items().filter((it) => it.kind === 'finished' && !seen.has(keyOfPair(it)));
      if (!counted.length && !finished.length) { noticeTime.info(vscode, 'No conversation needs you now.'); return; }
      const several = registry.size > 1;
      const labelOf = (id) => { const s = registry.get(id); return s ? sources.labelOf(s) : id; };
      const what = (it) => (it.dialog || !(it.questions > 0) ? waitReason.description(it.waitingFor) : t.questions(it.questions));
      const where = (it) => (it.elsewhere ? ' · ' + t.inProject(it.project) : '');
      const pick = await vscode.window.showQuickPick(counted.map((it) => ({ label: it.title,
        description: `${what(it)}${where(it)}${several ? ' · ' + labelOf(it.sourceId) : ''}`, detail: it.cwd || undefined, it, counted: true }))
        .concat(finished.map((it) => ({ label: it.title, description: `finished${several ? ' · ' + it.source : ''}`,
          detail: it.cwd || undefined, it }))),
      { placeHolder: t.attentionPick });
      if (!pick) return;
      if (pick.it.listKey) await listed.open(pick.it.listKey);
      else if (pick.counted) await commands.openConversation(pick.it);
      else await commands.openAttention(pick.it.sourceId, pick.it.sessionId);
    },
    statusLines: () => [
      `Answers folder: ${answersDir()} (${courier ? 'in use' : 'not made yet'})`,
      `Messages folder: ${path.join(mailHome(), messages.DIR)} (${mailbox ? `in use, at most ${maxInARow()} in a row` : 'not used: no extension here supports messages between conversations'})`,
      `In front: ${focus.sourceId ? `${focus.sourceId} ${focus.sessionId || '(no session yet)'}` : 'nothing'}`,
      ...registry.list().map((e) => `Source ${e.id}: ${sources.labelOf(e.source)}, from ${sources.extensionOf(e.source) || 'an unnamed extension'}, `
        + `plans in ${sources.planDirOf(e.source) || '(none given)'}`),
      ...sessionList.statusLines(),
    ],
  };
  Object.assign(commands, sessionList.commands);

  /* ── Trust, settings, folders, the tick ── */
  if (typeof vscode.workspace.onDidGrantWorkspaceTrust === 'function') {
    keep(vscode.workspace.onDidGrantWorkspaceTrust(() => {
      answerView.setRestricted(false);
      paintPlanView();
      courierNow();
      pumpSoon();
      tuneMail();
      refreshConversations(false);
      if (opts.limit) opts.limit.start();
    }));
  }
  keep(vscode.workspace.onDidChangeWorkspaceFolders(() => refreshConversations(true)));
  keep(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(`${CONFIG}.conversationsView`) || e.affectsConfiguration(`${CONFIG}.workPlanView`)
      || e.affectsConfiguration(`${CONFIG}.notifications`)) refreshConversations(true);
    if (e.affectsConfiguration(`${CONFIG}.messages`)) sayMax();
  }));
  const tick = setInterval(() => {
    askAll();
    refreshPlans([]);
    try { if (courier) { courier.sweep(); courier.pump(); } } catch (e) { say('answer: ' + ((e && e.message) || e)); }
    try { if (mailbox) mailbox.sweep(); } catch (e) { say('message: ' + ((e && e.message) || e)); }
  }, Number.isFinite(opts.refreshMs) ? opts.refreshMs : REFRESH_MS);
  if (opts.limit && trusted()) opts.limit.start();
  claimTab(true);
  refreshPlans();
  paintBadge();

  return {
    attach,
    detach,
    commands,
    setActive(on) { active = !!on; paintConversations(); },
    /* A dependent started listening for every conversation, so a pass runs at once. */
    listSoon() { askAll(); convSoon(); },
    planSummary: (sourceId, sessionId) => summaryFor(sourceId, sessionId),
    deliver,
    answerDraft,
    closeConversation,
    resumeConversation,
    /* Whether this window tells the user when a conversation starts to wait. While it does, a source can leave out its
       agent's own notice of the wait. */
    announcesWaits() { const s = notifySettings(); return !closing && !!active && trusted() && s.enabled && s.waiting; },
    /* The session list, for the interface sources are given (src/host.js). */
    sessionList: sessionList.list,
    /* For tests. */
    _parts: { workplan, view, conversationsTree, conversationsView, statusEntry, needs, opener, answerView, focus, courier: () => courier,
      mailbox: () => mailbox, messageIndex,
      deliveries: () => deliveries.size,
      plans: () => [...plans.keys()], summaries: () => [...summaries.values()].map((s) => [s.sourceId, s.sessionId]) },
    dispose() {
      closing = true;
      clearInterval(tick);
      if (answersPoll) { clearInterval(answersPoll); answersPoll = 0; }
      if (plansTimer) clearTimeout(plansTimer);
      if (convTimer) clearTimeout(convTimer);
      if (drawTimer) clearTimeout(drawTimer);
      if (rereadTimer) clearTimeout(rereadTimer);
      if (answersSoon) clearTimeout(answersSoon);
      if (mailPoll) { clearInterval(mailPoll); mailPoll = 0; }
      if (mailSoon) clearTimeout(mailSoon);
      dropWatch();
      dropMailWatch();
      if (mailbox) mailbox.dispose();
      if (courier) courier.dispose();
      for (const [t, fn] of waits) { clearTimeout(t); try { fn(); } catch (_) { /* closing anyway */ } }
      waits.clear();
      for (const d of subs.splice(0)) { try { d.dispose(); } catch (_) { /* already disposed */ } }
    },
  };
}

module.exports = { create, mdText, REFRESH_MS, LIST_WAIT_MS, SLOW_MS, ZONE_KEY, MAX_SUMMARIES, CLOSE_ANSWER_MS };
