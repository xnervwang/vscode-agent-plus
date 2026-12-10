// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Starts the host: the registration interface other extensions get from activate(), the check for whether anything
 * here uses this extension at all, and the views (src/views.js), which are built only once something does.
 *
 * start() returns before any other extension has activated and does nothing that waits: dependents are found in the
 * installed manifests, and everything that touches the disk is deferred and runs only while there is a dependent and
 * the workspace is trusted. The one exception is the watch for a later version of this extension (watchUpdates), which
 * reads one small file and needs only a trusted workspace.
 */
const path = require('path');
const vscode = require('vscode');
const sources = require('./sources');
const sessionWindows = require('./session-windows');

const ARCHIVE_MAX = 50;
const dependents = require('./dependents');
const compat = require('./compat');
const PACKAGE = require('../package.json');
const noticeTime = require('./notice-time');
const confirmRequest = require('./confirm-request');
const updateNotice = require('./update-notice');

const FAMILY = 'agent-plus';
/*
 * The views, the status bar entry and the commands are hidden by one context key, and it reads the other way round:
 * they show unless agentPlus.alone says this extension is installed with nothing that uses it. A key this extension
 * sets does not exist until activate() has run, and VS Code puts a window's panel back while extensions are still
 * starting: a view whose `when` wants a key of ours would be inactive at that moment (viewContainerModel.ts sets
 * state.active from the `when` when the view is added, which happens as the manifests are read), its container would
 * come up with nothing in it, and the panel the window had open would be replaced by another. Reading the key the other
 * way round means an unset key shows the views, which is what a window with a dependent installed wants. The price is
 * that a window which really is alone draws them for a moment before the key is set.
 *
 * The key is set the same way in Restricted Mode, where nothing that uses this extension can be seen at all: Claude
 * Code does not run there, and VS Code disables an extension whose own dependency is disabled. The views would be empty
 * either way, and what the reader asked for is that nothing is shown without a feature extension. What an untrusted
 * window does not do is say anything or write down that it has: a dependent that is only disabled, not missing, would
 * make that notice wrong, and once said it is said for good. It is worked out again on onDidGrantWorkspaceTrust.
 */
const ALONE_KEY = 'agentPlus.alone';
const HAD_KEY = 'agentPlus.hadDependents';
const TOLD_KEY = 'agentPlus.toldAlone';
/* How long after start the one-off notices wait, so they do not compete with the window opening. */
const NOTICE_DELAY_MS = 4000;
/* Every command the manifest declares. They are registered at once, so none is ever missing, and handed to the views
   once those exist. */
const COMMANDS = ['refreshWorkPlan', 'openWorkPlanFile', 'showWorkPlanDetail', 'showConversations', 'answerQuestion',
  'openConversation', 'showBrief', 'goToConversation', 'showStatus', 'restoreWebviewRequestLimit', 'chooseTokenMode', 'openAttention',
  'showAttention', 'showWorkPlanOf', 'answerQuestionOf', 'writeAboutRow', 'searchSessions', 'filterSessions', 'newSessionGroup',
  'reopenClosedConversation', 'findConversation', 'newTemporaryConversation'];

/* The interface returned when start() threw: present, so a dependent extension can tell why it was not taken. */
function unavailable(error) {
  const why = 'Agent Plus could not start: ' + String((error && error.message) || error || 'unknown error');
  return Object.freeze({
    family: FAMILY, version: PACKAGE.version, protocol: sources.PROTOCOL, accepts: sources.ACCEPTS.slice(), features: [],
    registerSource: () => ({ accepted: false, code: sources.REFUSED.failed, reason: why, registration: null }),
  });
}

const disposable = (fn) => (typeof vscode.Disposable === 'function' ? new vscode.Disposable(fn) : { dispose: fn });

async function offerReload(text) {
  const reload = 'Reload Window';
  if (await noticeTime.info(vscode, text, reload) === reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
}

/*
 * `opts.views(host)` builds the views and returns { attach(entry), detach(entry), dispose() } (src/views.js); without
 * it, sources register and nothing is drawn. `opts.limit` and `opts.tokenMode` build the request limit and the token
 * mode's notice and status bar entry (src/request-limit.js, src/token-choice.js). `opts.fetch` replaces fetch() for the
 * gallery lookups and `opts.noticeDelayMs` the wait before the one-off notices, in tests; `opts.viewOptions` is passed
 * on to the views.
 */
function start(context, log, opts = {}) {
  const say = (m) => { try { if (log) log.appendLine(`${new Date().toISOString()} ${m}`); } catch (_) { /* no log */ } };
  const memento = context.globalState;
  const core = { version: String(PACKAGE.version), accepts: sources.ACCEPTS.slice(), protocol: sources.PROTOCOL };
  const registry = new sources.Registry();
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); try { fn(); } catch (e) { say(`${(e && e.stack) || e}`); } }, ms); timers.add(t); return t; };
  let closing = false;
  let views = null;
  const host = {
    vscode, context, say, registry, core, later,
    trusted: () => vscode.workspace.isTrusted !== false,
    closing: () => closing,
  };

  /*
   * Every conversation of every source, for a dependent extension that links to conversations (allConversations in
   * docs/protocol.md). The views gather it from the lists they already read for the notifications, on each pass of the
   * Conversations tree, but only while something listens for its changes.
   */
  const everyone = { list: [], listeners: 0, changes: sources.emitter() };
  host.everyone = {
    wanted: () => everyone.listeners > 0,
    set(list, changed) {
      everyone.list = Object.freeze(list.map((c) => Object.freeze(Object.assign({}, c))));
      if (changed) everyone.changes.fire();
    },
  };
  const listenEveryone = (listener, thisArgs, disposables) => {
    if (typeof listener !== 'function') throw new TypeError('a listener is a function');
    const d = everyone.changes.event(listener, thisArgs);
    everyone.listeners++;
    let gone = false;
    const sub = disposable(() => { if (gone) return; gone = true; everyone.listeners--; d.dispose(); });
    if (Array.isArray(disposables)) disposables.push(sub);
    if (everyone.listeners === 1 && views && typeof views.listSoon === 'function') { try { views.listSoon(); } catch (_) { /* the next pass */ } }
    return sub;
  };

  /*
   * planSummary() and onDidChangePlanSummary, for a dependent extension that draws a plan bar (docs/protocol.md). The
   * views work the summaries out from the plans they read anyway, and fire one change per conversation, only while
   * something listens.
   */
  const summaryChanges = sources.emitter();
  let summaryListeners = 0;
  host.planSummaries = { wanted: () => summaryListeners > 0, fire: (e) => summaryChanges.fire(e) };
  const listenSummaries = (listener, thisArgs, disposables) => {
    if (typeof listener !== 'function') throw new TypeError('a listener is a function');
    const d = summaryChanges.event(listener, thisArgs);
    summaryListeners++;
    let gone = false;
    const sub = disposable(() => { if (gone) return; gone = true; summaryListeners--; d.dispose(); });
    if (Array.isArray(disposables)) disposables.push(sub);
    return sub;
  };
  const summaryOf = (a, b) => {
    const one = a && typeof a === 'object';
    const sourceId = one ? sources.get(a, 'sourceId') : a, sessionId = one ? sources.get(a, 'sessionId') : b;
    try { return views && typeof views.planSummary === 'function' ? views.planSummary(sourceId, sessionId) : null; } catch (e) { say(`plan summary: ${(e && e.message) || e}`); return null; }
  };

  /* deliver({ sourceId, sessionId, text }) resolves to a frozen { outcome, reason } and never rejects
     (docs/protocol.md). */
  const deliverTo = (target) => {
    const no = (reason) => Promise.resolve(Object.freeze({ outcome: 'notReceived', reason }));
    if (closing) return no('this window is closing');
    if (!host.trusted()) return no('Agent Plus sends nothing in Restricted Mode');
    try {
      if (!views || typeof views.deliver !== 'function') return no('nothing in this window uses Agent Plus');
      return Promise.resolve(views.deliver(target)).catch((e) => Object.freeze({ outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) }));
    } catch (e) { return no(String((e && e.message) || e).slice(0, 200)); }
  };
  /* answerDraft({ sourceId, sessionId, row, text, from }) resolves to a frozen { outcome, reason } and never rejects
     (docs/protocol.md). */
  const answerDraftTo = (target) => {
    const no = (reason) => Promise.resolve(Object.freeze({ outcome: 'notReceived', reason }));
    if (closing) return no('this window is closing');
    if (!host.trusted()) return no('Agent Plus takes no answers in Restricted Mode');
    try {
      if (!views || typeof views.answerDraft !== 'function') return no('nothing in this window uses Agent Plus');
      return Promise.resolve(views.answerDraft(target)).catch((e) => Object.freeze({ outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) }));
    } catch (e) { return no(String((e && e.message) || e).slice(0, 200)); }
  };
  /* closeConversation({ sourceId, sessionId, confirmed }) and resumeConversation({ sourceId, sessionId, text, title, cwd })
     resolve to a frozen result and never reject (docs/protocol.md); `none(reason, outcome)` builds the result when
     the call does not reach src/views.js or fails there. */
  const viewsDo = (name, target, none) => {
    if (closing) return Promise.resolve(none('this window is closing'));
    if (!host.trusted()) return Promise.resolve(none(`Agent Plus ${name === 'closeConversation' ? 'closes' : 'opens'} nothing in Restricted Mode`));
    try {
      if (!views || typeof views[name] !== 'function') return Promise.resolve(none('nothing in this window uses Agent Plus'));
      return Promise.resolve(views[name](target)).catch((e) => none(String((e && e.message) || e).slice(0, 200), 'failed'));
    } catch (e) { return Promise.resolve(none(String((e && e.message) || e).slice(0, 200), 'failed')); }
  };
  const closeTo = (target) => viewsDo('closeConversation', target, (reason, outcome = 'refused') => Object.freeze({ outcome, reason }));
  const resumeTo = (target) => viewsDo('resumeConversation', target, (reason, outcome = 'refused') => Object.freeze({ outcome, reason, opened: false }));
  const confirm = confirmRequest.create({ registry, trusted: () => host.trusted(), closing: () => closing, say });
  /* Asks only a source registered in this window; anything but an absolute path comes back as ''. */
  const planPathOf = (a, b) => {
    const one = a && typeof a === 'object';
    const sourceId = one ? sources.get(a, 'sourceId') : a, sessionId = one ? sources.get(a, 'sessionId') : b;
    if (!sources.usableId(sourceId) || !sources.usableId(sessionId)) return '';
    const source = registry.get(sourceId);
    const file = source ? sources.planFileOf(source, sessionId) : '';
    return file && path.isAbsolute(file) ? file : '';
  };

  /*
   * stewardOf(), stewardsOf() and onDidChangeStewards (docs/protocol.md): the stewards that look after a conversation.
   * stewardsOf() merges the lists of the sources with 'stewardList' and puts the conversation's lead first.
   * stewardOf() returns that lead; when no source marks one, it returns the first answer from the sources registered
   * here that list 'stewards'.
   * However many things change the answers in one turn, the event fires once.
   */
  const stewardChanges = sources.emitter();
  let stewardsDue = false;
  const stewardsMoved = () => {
    if (closing || stewardsDue) return;
    stewardsDue = true;
    later(() => { stewardsDue = false; if (!closing) stewardChanges.fire(); }, 0);
  };
  const listenStewards = (listener, thisArgs, disposables) => {
    if (typeof listener !== 'function') throw new TypeError('a listener is a function');
    const d = stewardChanges.event(listener, thisArgs);
    const sub = disposable(() => d.dispose());
    if (Array.isArray(disposables)) disposables.push(sub);
    return sub;
  };
  /* onDidChangeSessionDeletionDue: the session list's, once the views are built (src/session-list.js). */
  const dueChanges = sources.emitter();
  const listenDeletionDue = (listener, thisArgs, disposables) => {
    if (typeof listener !== 'function') throw new TypeError('a listener is a function');
    const d = dueChanges.event(listener, thisArgs);
    const sub = disposable(() => d.dispose());
    if (Array.isArray(disposables)) disposables.push(sub);
    return sub;
  };
  /* onDidChangeTemporary passes on the session list's event once the views are built (src/session-list.js). */
  const tempChanges = sources.emitter();
  const listenTemporary = (listener, thisArgs, disposables) => {
    if (typeof listener !== 'function') throw new TypeError('a listener is a function');
    const d = tempChanges.event(listener, thisArgs);
    const sub = disposable(() => d.dispose());
    if (Array.isArray(disposables)) disposables.push(sub);
    return sub;
  };
  /* Null in Restricted Mode, where deliver() could not hand anything to a steward either. */
  const stewardQuery = (a, b) => {
    const one = a && typeof a === 'object';
    const sourceId = one ? sources.get(a, 'sourceId') : a, sessionId = one ? sources.get(a, 'sessionId') : b;
    return host.trusted() && sources.usableId(sourceId) && sources.usableId(sessionId) ? { sourceId, sessionId } : null;
  };
  /* Merges the sources' lists in registration order. A steward that several sources list appears once, with the title
     the first of them gives, and the list stops at sources.MAX_STEWARDS. The first steward a source marks as lead goes
     first; a lead that a later source marks is kept as an ordinary entry. */
  const joinedStewards = (q) => {
    const all = new Map();
    let lead = '';
    for (const entry of registry.list()) {
      if (lead && all.size >= sources.MAX_STEWARDS) break;
      for (const s of sources.stewardsOf(entry.source, q.sourceId, q.sessionId)) {
        const key = sources.keyPart(s.sourceId) + '/' + sources.keyPart(s.sessionId);
        if (!lead && s.lead) lead = key;
        if (!all.has(key)) all.set(key, s);
      }
    }
    const out = [];
    if (lead) out.push({ ...all.get(lead), lead: true });
    for (const [key, s] of all) {
      if (out.length >= sources.MAX_STEWARDS) break;
      if (key !== lead) out.push({ ...s, lead: false });
    }
    return out;
  };
  const stewardOf = (a, b) => {
    const q = stewardQuery(a, b);
    if (!q) return null;
    const first = joinedStewards(q)[0];
    if (first && first.lead) return Object.freeze({ sourceId: first.sourceId, sessionId: first.sessionId });
    for (const entry of registry.list()) {
      const steward = sources.stewardOf(entry.source, q.sourceId, q.sessionId);
      if (steward) return steward;
    }
    return null;
  };
  /* Whether a VS Code window on this machine shows a conversation. Read from the window entries of the sources
     registered here (src/session-windows.js), at most every OPEN_MS. */
  const OPEN_MS = 2000;
  let shown = { at: 0, keys: new Map() };
  const shownAnywhere = (sourceId, sessionId) => {
    if (Date.now() - shown.at >= OPEN_MS) {
      const dirs = registry.list().map((e) => ({ sourceId: e.id, planDir: sources.planDirOf(e.source) }));
      shown = { at: Date.now(), keys: sessionWindows.elsewhere(dirs, { self: -1 }) };
    }
    return shown.keys.has(JSON.stringify([String(sourceId), String(sessionId)]));
  };
  const stewardsOf = (a, b) => {
    const q = stewardQuery(a, b);
    const out = q ? joinedStewards(q) : [];
    return Object.freeze(out.map((s) => Object.freeze({
      sourceId: s.sourceId, sessionId: s.sessionId, title: s.title, open: shownAnywhere(s.sourceId, s.sessionId), lead: s.lead,
    })));
  };
  /* Asks the sources with 'stewardManaged' about the supervisor in registration order and returns the first answer,
     with `open` added to each entry, or null. */
  const managedBy = (a, b) => {
    const q = stewardQuery(a, b);
    if (!q) return null;
    for (const entry of registry.list()) {
      const got = sources.managedBy(entry.source, q.sourceId, q.sessionId);
      if (!got) continue;
      const withOpen = (list) => list.map((s) => ({ sourceId: s.sourceId, sessionId: s.sessionId, title: s.title, open: shownAnywhere(s.sourceId, s.sessionId) }));
      return { leads: withOpen(got.leads), observes: withOpen(got.observes) };
    }
    return null;
  };
  const anyStewards = () => registry.list().some((entry) => sources.keepsStewards(entry.source));
  /* For the views: the plan summaries and the session list's hovers show who supervises a conversation, and a
     supervisor's own summary the conversations it manages. */
  host.stewardsOf = stewardsOf;
  host.managedBy = managedBy;
  host.shownAnywhere = shownAnywhere;
  host.onStewards = (fn) => stewardChanges.event(fn);

  /* VS Code's webview request limit (src/request-limit.js), when the caller provides one. */
  const limit = typeof opts.limit === 'function' ? opts.limit(host, { home: opts.home }) : null;
  /* Built before the first look for dependents below: that look writes to globalState, and this has to read it as an
     earlier version left it. */
  let choice = null;
  if (typeof opts.tokenMode === 'function') {
    try { choice = opts.tokenMode(host, { home: opts.home }); } catch (e) { say(`the token mode could not start: ${(e && e.stack) || e}`); choice = null; }
  }

  /* ── Whether anything uses this extension ── */
  let deps = [];
  host.dependents = () => deps.slice();
  let active = null;
  const setActive = (on) => {
    if (on === active) return;
    active = on;
    Promise.resolve(vscode.commands.executeCommand('setContext', ALONE_KEY, !on)).catch(() => {});
    if (on && !views && typeof opts.views === 'function' && !closing) {
      try { views = opts.views(host, Object.assign({ home: opts.home, limit }, opts.viewOptions)); } catch (e) { say(`the views could not be built: ${(e && e.stack) || e}`); views = null; }
      if (views) for (const entry of registry.list()) attachSafely(entry);
      if (views && views.sessionList) {
        try { views.sessionList.onDidChangeDeletionDue((e) => { if (!closing) dueChanges.fire(e); }); } catch (_) { /* none told */ }
        try { views.sessionList.onDidChangeTemporary((e) => { if (!closing) tempChanges.fire(Object.freeze({ sourceId: e.sourceId })); }); } catch (_) { /* none told */ }
      }
    }
    if (views && typeof views.setActive === 'function') { try { views.setActive(on); } catch (_) { /* drawn next time */ } }
    if (choice) { try { choice.setActive(on); } catch (e) { say(`token mode entry: ${(e && e.message) || e}`); } }
  };
  const attachSafely = (entry) => { try { views.attach(entry); } catch (e) { say(`could not show ${entry.id}: ${(e && e.message) || e}`); } };
  const rescan = () => {
    deps = dependents.dependentsOf(vscode.extensions.all);
    if (deps.length && memento) {
      if (!memento.get(HAD_KEY)) Promise.resolve(memento.update(HAD_KEY, true)).catch(() => {});
      /* Something uses it after all, so a notice that it was alone is taken back: it was said too early, and the next
         time it really is alone it has to be free to say so. */
      const told = memento.get(TOLD_KEY, {}) || {};
      if (told.alone) {
        const { alone, ...rest } = told;
        Promise.resolve(memento.update(TOLD_KEY, rest)).catch(() => {});
      }
    }
    setActive(deps.length > 0 || registry.size > 0);
    return deps;
  };
  rescan();
  say(`started ${core.version}, protocol ${core.protocol}, accepting ${core.accepts.join(', ')}; `
    + (deps.length ? `used by ${deps.map((d) => `${d.id} ${d.version}`).join(', ')}` : 'nothing installed uses it'));

  /* Once per kind: alone since it was installed, or left alone by the extensions that used it. An untrusted window says
     nothing and writes nothing down: a dependent it cannot see may only be a disabled one (see the comment on
     ALONE_KEY), and a notice is said once for good. */
  const tellIfAlone = async () => {
    if (closing || !host.trusted()) return;
    const told = (memento && memento.get(TOLD_KEY, {})) || {};
    const kind = dependents.notice({ dependents: rescan(), hadDependents: !!(memento && memento.get(HAD_KEY)), told });
    if (!kind) return;
    if (memento) await memento.update(TOLD_KEY, Object.assign({}, told, { [kind]: true }));
    if (kind === 'orphaned') {
      const text = 'Agent Plus does nothing on its own, and no extension that uses it is installed here any more. You can '
        + 'uninstall it in the Extensions view.';
      /* Uninstalling cannot put VS Code's request limit back: the uninstall hook runs where this extension is
         installed, which in a remote window is not the client, and deactivate runs after the extension host has
         dropped its connection to the client. This notice is the moment someone is about to uninstall. */
      const raised = limit && typeof limit.raised === 'function' ? await limit.raised().catch(() => false) : false;
      if (!raised) { noticeTime.info(vscode, text); return; }
      const put = 'Put Back the Request Limit';
      const pick = await noticeTime.info(vscode, text + ' VS Code\'s webview request limit is still 1000000, and '
        + 'uninstalling does not put it back: put it back first.', put);
      if (pick === put) await limit.putBack();
      return;
    }
    const buttons = dependents.KNOWN.map((k) => `Install ${k.name}`);
    const used = dependents.nameList(dependents.KNOWN.map((k) => k.name));
    const pick = await noticeTime.info(vscode, `Agent Plus is used by ${used}, `
      + 'which install it themselves. On its own it does nothing.', ...buttons);
    const chosen = dependents.KNOWN[buttons.indexOf(pick)];
    if (chosen) await vscode.commands.executeCommand('workbench.extensions.installExtension', chosen.id);
  };

  /*
   * VS Code says nothing when a later version of this extension is installed, and this window keeps running the build
   * it started with until it is reloaded (src/update-notice.js). This window does not show the reload notice in
   * Restricted Mode.
   */
  let updates = null;
  const watchUpdates = () => {
    if (updates || closing || !host.trusted() || !context.globalStorageUri || !context.extensionPath) return;
    const running = core.version;
    try {
      updates = updateNotice.create({
        file: updateNotice.listFile(context.extensionPath, context.globalStorageUri.fsPath), id: dependents.SELF, running,
        offer: (version) => offerReload(`Agent Plus ${version} is installed. Reload the window once to start it; until then this window runs ${running}.`)
          .catch((e) => say(`reloading for ${version}: ${(e && e.message) || e}`)),
        log: say,
      });
      context.subscriptions.push(updates);
    } catch (e) { say(`watching for a later version of this extension: ${(e && e.message) || e}`); }
  };
  watchUpdates();

  /* A dependent whose manifest declares a protocol this build does not take is told about before it even registers. */
  const offerFor = (ext) => {
    const who = compat.behind(ext.protocol, core.accepts);
    if (!who) return Promise.resolve('');
    return compat.offer({ vscode, memento, who, ext, core, fetch: opts.fetch, say, selfTold: () => !!updates && updates.watching() });
  };
  const checkDeclared = () => {
    if (closing) return;
    for (const ext of rescan()) offerFor(ext).catch((e) => say(`update notice for ${ext.id}: ${(e && e.message) || e}`));
  };
  /*
   * The notice waits, and every change to the installed extensions makes it wait again. A remote installs extensions
   * one at a time, and this one can be in place for several seconds before whichever extension pulled it in: saying it
   * is alone then would be wrong, and it is said once for good.
   */
  const noticeWait = Number.isFinite(opts.noticeDelayMs) ? opts.noticeDelayMs : NOTICE_DELAY_MS;
  let noticeTimer = 0;
  const armNotice = () => {
    if (closing) return;
    if (noticeTimer) { clearTimeout(noticeTimer); timers.delete(noticeTimer); }
    noticeTimer = later(() => {
      noticeTimer = 0;
      tellIfAlone().catch((e) => say(`alone notice: ${(e && e.message) || e}`));
      if (choice) choice.ask().catch((e) => say(`token mode notice: ${(e && e.message) || e}`));
    }, noticeWait);
  };
  armNotice();
  later(() => checkDeclared(), noticeWait);
  context.subscriptions.push(vscode.extensions.onDidChange(() => { rescan(); checkDeclared(); armNotice(); if (choice) choice.paint(); }));
  /* Trusting the workspace is when an extension disabled with the agent it extends comes back, and the first point at
     which being alone means anything. */
  if (typeof vscode.workspace.onDidGrantWorkspaceTrust === 'function') {
    context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => { rescan(); armNotice(); watchUpdates(); if (anyStewards()) stewardsMoved(); }));
  }

  /* ── Registration ── */
  const unhook = (subs) => { for (const d of subs) { try { d.dispose(); } catch (_) { /* already disposed */ } } subs.length = 0; };
  const register = (source) => {
    const fail = (code, reason) => ({ accepted: false, code, reason, registration: null });
    if (closing) return fail(sources.REFUSED.closing, 'the window is closing');
    const reserved = registry.reserve(source, sources.idOf(source));
    if (!reserved.ok) {
      if (reserved.code === sources.REFUSED.coreTooOld || reserved.code === sources.REFUSED.sourceTooOld) {
        const id = sources.extensionOf(source);
        const known = rescan().find((d) => d.id === id);
        const ext = known ? Object.assign({}, known, { protocol: sources.get(source, 'protocol') })
          : id ? { id, name: sources.labelOf(source) || id, version: '', protocol: sources.get(source, 'protocol') } : null;
        if (ext) offerFor(ext).catch((e) => say(`update notice for ${id}: ${(e && e.message) || e}`));
      }
      return fail(reserved.code, reserved.why);
    }
    const entry = reserved.entry;
    let remove = () => {};
    try {
      remove = registry.commit(entry);
    } catch (e) {
      registry.release(entry);
      return fail(sources.REFUSED.failed, 'it could not be attached: ' + ((e && e.message) || e));
    }
    /* Building the views attaches every registered source, this one included. */
    const built = !!views;
    setActive(true);
    if (views && built) attachSafely(entry);
    let gone = false;
    const looksAfter = sources.keepsStewards(source);
    if (looksAfter) {
      const d = sources.listen(source, 'onDidChangeStewards', () => { if (!gone) stewardsMoved(); });
      if (d) entry.subs.push(d);
      stewardsMoved();
    }
    /*
     * Order matters. Listening stops first and the registry drops the entry next, so that when the views work out which
     * conversation is in front again they cannot offer the tab back to the source that is going away: it is still in
     * the registry while views.detach() runs, and the tab in front may well be its own. Whether anything still uses
     * this extension is worked out last, once the registry is as it will be.
     */
    const registration = disposable(() => {
      if (gone) return;
      gone = true;
      unhook(entry.subs);
      remove();
      try { if (views) views.detach(entry); } catch (_) { /* already gone */ }
      say(`conversation source removed: ${entry.id}`);
      if (looksAfter) stewardsMoved();
      if (!closing) rescan();
    });
    return { accepted: true, code: '', reason: '', registration };
  };

  const agentPlus = Object.freeze({
    family: FAMILY,
    version: core.version,
    protocol: core.protocol,
    accepts: core.accepts.slice(),
    features: sources.FEATURES.concat('sessionList', 'archive', 'rename', 'temporary', 'answerDraft', 'closeConversation', 'resumeConversation'),
    registerSource(source) {
      let r;
      try { r = register(source); } catch (e) { r = { accepted: false, code: sources.REFUSED.failed, reason: String((e && e.message) || e), registration: null }; }
      say(r.accepted ? `conversation source registered: ${sources.labelOf(source)} (${sources.idOf(source)})`
        : `a conversation source was not registered (${r.code}): ${r.reason}`);
      return Object.freeze(r);
    },
    allConversations() { return everyone.list; },
    onDidChangeAllConversations: listenEveryone,
    /* With 'planSummary': the figures for one conversation's plan bar, or null for no bar. */
    planSummary: summaryOf,
    /* With 'planSummary': vscode.Event<{ sourceId, sessionId }>, a conversation whose summary has changed. */
    onDidChangePlanSummary: listenSummaries,
    /* With 'deliver'. */
    deliver: deliverTo,
    /* With 'answerDraft'. */
    answerDraft: answerDraftTo,
    /* With 'closeConversation': closes the editor tab of a conversation in the window that shows it. */
    closeConversation: closeTo,
    /* With 'resumeConversation': opens a conversation that no window shows, in a window that has its project open, and
       sends it `text`. */
    resumeConversation: resumeTo,
    /* With 'confirmRequest' (src/confirm-request.js). */
    confirmRequest: (sourceId, sessionId, kind, text, details) => confirm(sourceId, sessionId, kind, text, details),
    /* With 'planPathOf'. */
    planPathOf,
    /* With 'stewards': the steward of that conversation, its lead when a source marks one, as a frozen
       { sourceId, sessionId }, or null. */
    stewardOf,
    /* With 'stewardList': up to sources.MAX_STEWARDS supervisors of the conversation, as a frozen array of frozen
       { sourceId, sessionId, title, open, lead }; with 'stewardLead', `lead` is true on the lead alone, which comes first. */
    stewardsOf,
    /* With 'stewards' or 'stewardList': vscode.Event<void>, stewardOf() or stewardsOf() may answer differently, or a
       source with 'stewardManaged' may give a supervisor another list. */
    onDidChangeStewards: listenStewards,
    /* Whether this window shows its own notification when a conversation starts waiting for the user (feature
       'waitingFor'). */
    announcesWaits() {
      try { return !closing && !!views && typeof views.announcesWaits === 'function' && views.announcesWaits() === true; } catch (_) { return false; }
    },
    /* With 'sessionList': whether the session list archives and deletes conversations on its own in this window now. */
    sessionListManages() {
      try { return !closing && !!views && !!views.sessionList && views.sessionList.manages() === true; } catch (_) { return false; }
    },
    /* With 'sessionList': session id -> when the list deletes that conversation of `sourceId`, or null. */
    sessionDeletionDue(sourceId) {
      try { return views && views.sessionList ? views.sessionList.deletionDue(String(sourceId)) : Object.freeze({}); } catch (_) { return Object.freeze({}); }
    },
    /* With 'sessionList': vscode.Event<{ sourceId }>. */
    onDidChangeSessionDeletionDue: listenDeletionDue,
    /* With 'temporary' (docs/protocol.md, Temporary conversations). */
    isTemporary(sourceId, sessionId) {
      try { return !closing && !!views && !!views.sessionList && views.sessionList.isTemporary(String(sourceId), String(sessionId)) === true; } catch (_) { return false; }
    },
    /* With 'temporary': the temporary session ids of `sourceId`, a frozen array. */
    temporaryIds(sourceId) {
      try { return views && views.sessionList ? views.sessionList.temporaryIds(String(sourceId)) : Object.freeze([]); } catch (_) { return Object.freeze([]); }
    },
    /* With 'temporary': vscode.Event<{ sourceId }>. */
    onDidChangeTemporary: listenTemporary,
    /* With 'temporary': registers as temporary a conversation the source has just started. Never rejects. */
    async addTemporary(sourceId, sessionId, opts) {
      const by = opts && opts.by === 'supervisor' ? 'supervisor' : 'source';
      if (closing || !views || !views.sessionList) return Object.freeze({ ok: false, reason: 'this window has no session list' });
      try { const r = views.sessionList.addTemporary(String(sourceId || ''), String(sessionId || ''), { by }); return Object.freeze({ ok: r.ok === true, reason: String(r.reason || '') }); }
      catch (e) { return Object.freeze({ ok: false, reason: String((e && e.message) || e) }); }
    },
    /* With 'archive' (docs/protocol.md). */
    async archive(arg) {
      const sourceId = arg && typeof arg.sourceId === 'string' ? arg.sourceId.trim() : '';
      const ids = [...new Set((arg && Array.isArray(arg.sessionIds) ? arg.sessionIds : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].slice(0, ARCHIVE_MAX);
      const all = (outcome, reason) => Object.freeze(ids.map((sessionId) => Object.freeze({ sessionId, outcome, reason })));
      if (!sourceId) return all('refused', 'no source was named');
      if (closing || !views || !views.sessionList || typeof views.sessionList.archiveFor !== 'function') return all('refused', 'this window has no session list');
      try {
        return Object.freeze((await views.sessionList.archiveFor(sourceId, ids)).map((r) => Object.freeze({ sessionId: r.sessionId, outcome: r.outcome, reason: r.reason })));
      } catch (e) { return all('refused', String((e && e.message) || e)); }
    },
    /* With 'rename' (docs/protocol.md): that source's runSessionAction('rename', [sessionId], { title, by, steward }).
       Never rejects. */
    async rename(arg) {
      const text = (k) => (arg && typeof arg[k] === 'string' ? arg[k].trim() : '');
      const sourceId = text('sourceId'), sessionId = text('sessionId');
      const title = text('title').replace(/\s+/g, ' ');
      const given = arg ? arg.by : undefined;
      const answer = (outcome, reason) => Object.freeze({ sessionId, outcome, reason });
      if (!sourceId) return answer('refused', 'no source was named');
      if (!sessionId) return answer('refused', 'no conversation was named');
      if (!title) return answer('refused', 'the title is empty');
      if (given !== undefined && given !== null && given !== '' && given !== 'user' && given !== 'supervisor') return answer('refused', 'by is "user" or "supervisor"');
      if (closing || !views || !views.sessionList || typeof views.sessionList.renameFor !== 'function') return answer('refused', 'this window has no session list');
      try {
        const r = await views.sessionList.renameFor(sourceId, sessionId, title, { by: given === 'supervisor' ? 'supervisor' : 'user', steward: text('steward') });
        return answer(r.outcome, r.reason);
      } catch (e) { return answer('failed', String((e && e.message) || e)); }
    },
  });

  /* ── Commands ── */
  const status = () => {
    const lines = [
      `Agent Plus ${core.version}: protocol ${core.protocol}, accepts ${core.accepts.join(', ')}`,
      `Workspace trusted: ${host.trusted() ? 'yes' : 'no (Restricted Mode: read only)'}`,
      `Extensions using it: ${deps.map((d) => `${d.id} ${d.version} (protocol ${d.protocol || 'not declared'})`).join(', ') || 'none'}`,
      ...(choice ? choice.statusLines() : []),
      ...(views ? views.commands.statusLines() : ['The views are not built: nothing here uses this extension.']),
    ];
    if (log) { for (const l of lines) log.appendLine(l); try { log.show(true); } catch (_) { /* no panel */ } }
    return lines;
  };
  const run = (name, args) => {
    if (name === 'showStatus') return status();
    if (name === 'restoreWebviewRequestLimit') return limit ? limit.putBack() : undefined;
    if (name === 'chooseTokenMode') return choice ? choice.choose() : undefined;
    const fn = views && views.commands[name];
    return typeof fn === 'function' ? fn(...args) : undefined;
  };
  for (const name of COMMANDS) {
    try {
      context.subscriptions.push(vscode.commands.registerCommand(`agentPlus.${name}`, (...args) => {
        try { return Promise.resolve(run(name, args)).catch((e) => say(`${name}: ${(e && e.message) || e}`)); }
        catch (e) { say(`${name}: ${(e && e.message) || e}`); return undefined; }
      }));
    } catch (e) { say(`could not register agentPlus.${name}: ${(e && e.message) || e}`); }
  }

  context.subscriptions.push({ dispose: () => {
    closing = true;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    if (views) { try { views.dispose(); } catch (_) { /* closing anyway */ } views = null; }
    if (limit) { try { limit.dispose(); } catch (_) { /* closing anyway */ } }
    if (choice) { try { choice.dispose(); } catch (_) { /* closing anyway */ } }
    for (const entry of registry.list()) unhook(entry.subs);
    registry.clear();
    everyone.changes.dispose();
    summaryChanges.dispose();
    stewardChanges.dispose();
    dueChanges.dispose();
    tempChanges.dispose();
  } });
  host.api = agentPlus;
  host.views = () => views;
  host.tokenChoice = () => choice;
  return agentPlus;
}

module.exports = { start, unavailable, FAMILY, ALONE_KEY, HAD_KEY, TOLD_KEY, NOTICE_DELAY_MS, COMMANDS };
