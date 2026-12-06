// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Sets up the session list in a window, for src/views.js: the list (src/session-list.js) with what it needs from this
 * window, its webview view (src/session-list-view.js), its title bar commands and Ctrl+Shift+T, and the context key
 * that gives Ctrl+Shift+T to the list only when the last thing this window closed was a conversation.
 *
 * A conversation counts as asking the user something when a question row in its plan is newer than the user's last
 * message, as in the Conversations view (src/conversations.js activityOf). Plans are read only for conversations active
 * in the last ASKS_DAYS days, since the list may hold thousands, plus any that are open or running, however old.
 */
const sources = require('./sources');
const noticeTime = require('./notice-time');
const { planQuestions } = require('./folders');
const { createSessionList } = require('./session-list');
const { SessionListView } = require('./session-list-view');
const rules = require('./session-rules');

const VIEW_ID = 'agentPlus.sessions';
const SETTINGS = 'agentPlus.sessions';
const TEMP_SETTINGS = 'agentPlus.temporaryConversations';
const CLOSED_KEY = 'agentPlus.lastClosedWasConversation';
const ASKS_DAYS = 14;

/*
 * `host` is { vscode, context, registry, say, trusted(), shared(name), planOf(sourceId, sessionId), waits(),
 * openElsewhere(target) } from src/views.js; `planOf` gives { plan }, and `waits` and `openElsewhere` become the list's
 * `waits` and `open` (src/session-list.js).
 */
function startSessionList(host, opts = {}) {
  const { vscode, context, registry, say } = host;
  const now = opts.now || Date.now;
  const subs = [];
  const keep = (d) => { if (d) subs.push(d); return d; };
  const settings = () => {
    const c = vscode.workspace.getConfiguration(SETTINGS);
    const num = (k, d, min, max) => { const v = Number(c.get(k, d)); return Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : d; };
    return { archiveAfterDays: num('archiveAfterDays', 14, 0, 3650), deleteArchived: c.get('deleteArchived', true) !== false,
      deleteAfterDays: num('deleteAfterDays', 90, 1, 3650), recentlyClosed: num('recentlyClosed', 10, 0, 50),
      hideBackground: c.get('hideBackground', true) !== false,
      tempMinutes: (() => { const v = Number(vscode.workspace.getConfiguration(TEMP_SETTINGS).get('deleteAfterMinutes', 10)); return Number.isFinite(v) ? Math.max(1, Math.min(1440, Math.floor(v))) : 10; })() };
  };
  /* How many questions of the plan were asked after the user's last message; 0 without a lastUserAt. */
  const asksOf = (sourceId, s, { near = false } = {}) => {
    if (!(s.lastUserAt > 0) || (!near && now() - (s.lastActiveAt || 0) > ASKS_DAYS * 86400e3)) return 0;
    const got = host.planOf(sourceId, s.sessionId);
    const plan = got && got.plan;
    if (!plan || plan.error) return 0;
    return planQuestions(plan.nodes).filter((q) => q.since > s.lastUserAt).length;
  };
  let lastClosed = false;
  const setClosed = (on) => {
    if (on === lastClosed) return;
    lastClosed = on;
    Promise.resolve(vscode.commands.executeCommand('setContext', CLOSED_KEY, on)).catch(() => {});
  };
  const list = createSessionList({
    vscode, registry, say, trusted: host.trusted, settings, memento: context.workspaceState, globalMemento: context.globalState,
    asksOf, waits: host.waits, open: host.openElsewhere, shared: host.shared, closed: () => setClosed(true),
    stewards: host.stewards, language: () => vscode.env.language,
  }, opts.list || {});
  const view = new SessionListView(vscode, { list, extensionUri: context.extensionUri, say });
  keep(vscode.window.registerWebviewViewProvider(VIEW_ID, view));
  keep({ dispose: () => view.dispose() });

  const groups = vscode.window.tabGroups;
  if (groups && typeof groups.onDidChangeTabs === 'function') {
    keep(groups.onDidChangeTabs((e) => {
      const gone = (e && e.closed) || [];
      if (!gone.length) return;
      const isConversation = (t) => (registry.entries || []).some((en) => sources.supports(en.source, 'sessions')
        && sources.usableId(sources.call(en.source, 'sessionForTab', [t], null)));
      setClosed(gone.some(isConversation));
    }));
  }
  keep(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(TEMP_SETTINGS) && !e.affectsConfiguration(SETTINGS)) { list.schedule(); return; }
    if (!e.affectsConfiguration(SETTINGS)) return;
    list.schedule();
    /* A new rule for archiving or deleting is applied at once rather than at the next hourly pass. */
    if (['archiveAfterDays', 'deleteArchived', 'deleteAfterDays'].some((k) => e.affectsConfiguration(`${SETTINGS}.${k}`))) {
      setTimeout(() => { list.refresh().then(() => list.sweep({ now: true })).catch((err) => say(`session list: sweep: ${(err && err.message) || err}`)); }, 500);
    }
  }));
  keep(vscode.workspace.onDidChangeWorkspaceFolders(() => list.folderChanged()));
  if (typeof vscode.workspace.onDidGrantWorkspaceTrust === 'function') {
    keep(vscode.workspace.onDidGrantWorkspaceTrust(() => { list.store().flush(); list.schedule(); }));
  }
  const tick = setInterval(() => list.schedule(), Number.isFinite(opts.tickMs) ? opts.tickMs : 30000);
  keep({ dispose: () => clearInterval(tick) });

  const reveal = () => Promise.resolve(vscode.commands.executeCommand(`${VIEW_ID}.focus`)).catch(() => {});
  const commands = {
    searchSessions: async () => { if (!view.visible) await reveal(); view.tell({ type: 'search' }); },
    filterSessions: async () => { if (!view.visible) await reveal(); view.tell({ type: 'filter' }); },
    newSessionGroup: async () => {
      if (!view.visible) await reveal();
      const r = await list.groupAct('newGroup');
      if (r && r.renameGroup) view.tell({ type: 'startRenameGroup', groupId: r.renameGroup });
    },
    /* Find Conversation: the list's conversations of every agent, by title, branch, or four or more characters of the id
       (src/session-rules.js matches); picking one opens it. The box shows each conversation's id on its detail line,
       where VS Code highlights what was typed only while matchOnDetail is on; it is on for text that may match an id,
       so that a part of the id typed shows where it matched, and not for shorter text, which matches titles only. */
    findConversation: () => {
      const qp = vscode.window.createQuickPick();
      qp.placeholder = 'Search titles, or four or more characters of a conversation id';
      const labels = new Map((registry.entries || []).map((e) => [e.id, sources.labelOf(e.source)]));
      const items = (q) => list.rows().filter((r) => !r.hidden && rules.matches(r, q)).sort(rules.compare).slice(0, 200)
        .map((r) => ({ label: r.title || '(untitled)', description: `${labels.get(r.sourceId) || r.sourceId}${r.archived ? ' · archived' : ''}`,
          detail: r.sessionId, key: r.key, alwaysShow: true }));
      qp.items = items('');
      if (typeof qp.onDidChangeValue === 'function') {
        qp.onDidChangeValue((typed) => {
          const q = String(typed || '').trim();
          qp.matchOnDetail = rules.matchesIds(q);
          qp.items = items(q);
        });
      }
      qp.onDidAccept(() => { const it = qp.selectedItems[0]; qp.hide(); if (it) list.open(it.key).catch((e) => say(`find: ${(e && e.message) || e}`)); });
      qp.onDidHide(() => qp.dispose());
      qp.show();
    },
    /* New Temporary Conversation: in the agent and place the New bar would use, or, when that agent has no temporary
       conversations, in the first agent that has them. */
    newTemporaryConversation: async () => {
      await list.refresh();
      const m = list.model();
      const src = (m.sources || []).find((x) => x.id === m.newSource);
      if (!src || !src.temporary) {
        const can = (m.sources || []).filter((x) => x.temporary && (x.create || []).length);
        if (!can.length) { noticeTime.info(vscode, 'None of the agents in this window can start temporary conversations.'); return 'nowhere'; }
        return list.create(can[0].id, m.newWhere, '', { temporary: true });
      }
      return list.create(src.id, m.newWhere, '', { temporary: true });
    },
    /* Ctrl+Shift+T after a conversation was closed reopens it; when no closed conversation is left, it reopens the
       editor VS Code would have. */
    reopenClosedConversation: async () => {
      const r = await list.reopenLast();
      if (r !== null) return;
      setClosed(false);
      await vscode.commands.executeCommand('workbench.action.reopenClosedEditor');
    },
  };

  return {
    list, view, commands,
    attach: () => list.schedule(),
    detach: () => list.schedule(),
    statusLines: () => {
      const p = list.project();
      return [`Session list: project ${p.label} (${p.key}), ${list.rows().length} conversations, ${list.manages() ? 'archives and deletes on its own here' : 'read only here'}`];
    },
    dispose() { for (const d of subs.splice(0)) { try { d.dispose(); } catch (_) { /* gone */ } } list.dispose(); },
  };
}

module.exports = { startSessionList, VIEW_ID, SETTINGS, CLOSED_KEY, ASKS_DAYS };
