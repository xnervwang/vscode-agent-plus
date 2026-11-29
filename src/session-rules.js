// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The session list's rules, as functions over plain values (docs/protocol.md, Session list): how a row is drawn, which
 * section it goes in, what each filter keeps, and what may be archived or deleted. src/session-list.js gathers the
 * values; the page draws the result.
 *
 * A row here is { key, sourceId, sessionId, title, branch, lastActiveAt, lastReplyAt, viewedAt, activity, waitingFor,
 * asks, kind, agentUnseen, here, elsewhere, pinned, archived, archivedAt, group, seenAt, unreadMark, closedAt }: what
 * the source listed, what this window and the other windows show, and what the store keeps for it. `asks` is true when
 * the conversation's plan has a question newer than the user's last message.
 */

const DAY_MS = 24 * 3600 * 1000;
const DOTS = ['red', 'redRing', 'green', 'greenRing', ''];
const FILTERS = ['all', 'open', 'running', 'needs', 'pinned'];

/* Red for whatever waits on the user: a dialog, or a question in the plan asked after their last message. Both come
   before a turn or background work running. A question while a turn or background work runs is drawn as a ring, since
   the agent is not yet waiting on it. */
function dotOf(row) {
  const a = row && row.activity;
  const busy = a === 'working' || a === 'background';
  if (row && (row.asks || a === 'waiting')) return busy ? 'redRing' : 'red';
  if (a === 'working') return 'green';
  if (a === 'background') return 'greenRing';
  return '';
}

/* A dialog: a wait for a permission, a choice, a question form or a plan to review, anything but a question in the
   plan. */
const dialogOf = (row) => !!row && row.activity === 'waiting' && !!row.waitingFor && row.waitingFor.kind !== 'planQuestion';

/* What the session list's Needs you filter, its count and badge, the status bar's "N conversations need you" and the
   Conversations tab's badge all count. */
const needsYou = (row) => ['red', 'redRing'].includes(dotOf(row));
const runs = (row) => !!row && (row.activity === 'working' || row.activity === 'background');
const busy = (row) => !!row && (runs(row) || row.activity === 'waiting');

function stripeOf(row) {
  if (!row) return '';
  if (row.here) return 'here';
  if (row.elsewhere && row.elsewhere.length) return 'elsewhere';
  if (row.closedAt > 0) return 'closed';
  return '';
}

/* Unread: marked unread by the user, or a reply newer than both the last one seen here and the agent's own record of
   showing it. Seeing a conversation, or marking it read, clears the mark. */
function unread(row) {
  if (!row) return false;
  if (row.unreadMark || row.agentUnseen) return true;
  const seen = Math.max(+row.seenAt || 0, +row.viewedAt || 0);
  return +row.lastReplyAt > 0 && +row.lastReplyAt > seen;
}

/* Open in this window or anywhere else: another VS Code window, a terminal, a command-line run. The page draws all of
   these with a stripe (stripeOf). */
const isOpen = (row) => !!row && (!!row.here || !!(row.elsewhere && row.elsewhere.length));

/* The start of the 15-minute slot that `ms` falls in, on this machine's clock: 10:00 for any time from 10:00 to 10:14.
   A slot starts where the local clock reads :00, :15, :30 or :45, whatever the time zone's offset. 0 for no time. */
function slotOf(ms) {
  const t = +ms || 0;
  if (!(t > 0)) return 0;
  const d = new Date(t);
  return t - ((d.getMinutes() % 15) * 60e3 + d.getSeconds() * 1e3 + d.getMilliseconds());
}

const byTitle = (a, b) => String(a.title || '').localeCompare(String(b.title || '')) || String(a.key).localeCompare(String(b.key));
const byActivity = (a, b) => (+b.lastActiveAt || 0) - (+a.lastActiveAt || 0) || byTitle(a, b);
/* The order of a group or Ungrouped with nothing kept from an earlier showing: the open rows, then the closed ones,
   each part by last activity, newest first. Neither pinning nor running moves a row. */
const compare = (a, b) => (isOpen(b) - isOpen(a)) || byActivity(a, b);
const byArchive = (a, b) => (+b.archivedAt || 0) - (+a.archivedAt || 0) || byTitle(a, b);

/*
 * The open rows of a group or Ungrouped, by slot of their last activity, newest slot first. Within a slot, the rows
 * that were in it at the last showing keep the order they had; a row whose activity moved it up from an older slot
 * since then, or a conversation started within the slot, goes before them, and any other row, such as a conversation
 * just opened, after them, each of these two by last activity. `before` is what placesOf() kept of the last showing
 * for this section; with none, every row counts as new and the slot goes by last activity alone.
 */
function openOrder(rows, before) {
  const slot = new Map(rows.map((r) => [r, slotOf(r.lastActiveAt)]));
  const was = (r) => (before && before.get(r.key)) || null;
  const tier = (r) => {
    const b = was(r);
    if (!b) return before && +r.createdAt >= slot.get(r) ? 0 : 2;
    return b.slot === slot.get(r) ? 1 : b.slot < slot.get(r) ? 0 : 2;
  };
  return rows.slice().sort((a, b) => (slot.get(b) - slot.get(a)) || (tier(a) - tier(b))
    || (tier(a) === 1 ? was(a).at - was(b).at : byActivity(a, b)));
}
const ordered = (list, before) => openOrder(list.filter(isOpen), before).concat(list.filter((r) => !isOpen(r)).sort(byActivity));

/*
 * The sections: Recently closed, then each group in `groups` order, Ungrouped, Archived. A conversation is in its
 * group, Ungrouped or Archived once; one closed in this window lately is in Recently closed as well, newest closed
 * first, at most `recent` of them. A group shows when it holds a row or was made in this window (`made`), which keeps
 * an empty group the user just made. `groups` is [{ id, name, made }] in the order the user put them. A group and
 * Ungrouped put their open rows first (openOrder, given `before`, the placesOf() of the last showing) and then the
 * closed ones by last activity; Archived goes by when each was archived, newest first.
 */
function sections(rows, { groups = [], recent = 10, before = null } = {}) {
  const known = new Set(groups.map((g) => g.id));
  const live = rows.filter((r) => !r.archived);
  const out = [];
  const kept = (key) => (before && before.get(key)) || null;
  const closed = rows.filter((r) => r.closedAt > 0 && !r.here).sort((a, b) => b.closedAt - a.closedAt).slice(0, Math.max(0, recent));
  out.push({ key: 'closed', label: 'Recently closed', rows: closed });
  for (const g of groups) {
    const key = `group:${g.id}`;
    const inside = ordered(live.filter((r) => r.group === g.id), kept(key));
    if (inside.length || g.made) out.push({ key, groupId: g.id, label: g.name, rows: inside, made: !!g.made });
  }
  out.push({ key: 'ungrouped', label: 'Ungrouped', rows: ordered(live.filter((r) => !r.group || !known.has(r.group)), kept('ungrouped')) });
  out.push({ key: 'archived', label: 'Archived', rows: rows.filter((r) => r.archived).sort(byArchive) });
  return out;
}

/* What sections() needs of this showing to keep its order at the next: for each group and Ungrouped, a Map from the
   key of each open row to { slot, at }, its slot and its place among the open rows. */
function placesOf(parts) {
  const out = new Map();
  for (const p of parts || []) {
    if (p.key !== 'ungrouped' && !String(p.key).startsWith('group:')) continue;
    const m = new Map();
    for (const r of p.rows) if (isOpen(r)) m.set(r.key, { slot: slotOf(r.lastActiveAt), at: m.size });
    out.set(p.key, m);
  }
  return out;
}

/* A row whose state its source has not read yet (`detail` false) draws no dot, so it is not in Needs you either. */
function passes(row, filter) {
  if (filter === 'open') return !!row.here;
  if (filter === 'running') return runs(row);
  if (filter === 'needs') return row.detail !== false && needsYou(row);
  if (filter === 'pinned') return !!row.pinned;
  return true;
}

/* How many rows each filter keeps, counting each conversation once. */
function counts(rows) {
  const out = {};
  for (const f of FILTERS) out[f] = rows.filter((r) => passes(r, f)).length;
  return out;
}

/*
 * Whether the list archives this conversation on its own: inactive for `days` days, and not open anywhere, running or
 * waiting, asking a question, unread, in a group or pinned.
 */
function archiveDue(row, { days, now = Date.now(), groups = null } = {}) {
  if (!(days > 0) || !row || row.archived || row.pinned) return false;
  if (row.group && (!groups || groups.has(row.group))) return false;
  if (row.here || (row.elsewhere && row.elsewhere.length) || busy(row) || dotOf(row) || unread(row)) return false;
  const last = +row.lastActiveAt || 0;
  return last > 0 && now - last >= days * DAY_MS;
}

/* Why a conversation cannot be deleted now, or '' when it can. */
function deleteBlocker(row) {
  if (!row) return 'it is not in the list';
  if (!row.archived) return 'only an archived conversation can be deleted';
  if (row.pinned) return 'it is pinned';
  if (row.here) return 'it is open in this window';
  if (row.elsewhere && row.elsewhere.length) return `it is open in ${row.elsewhere[0].label || 'another place'}`;
  if (busy(row)) return 'it is running';
  return '';
}

/* When an archived conversation is due for deletion, counting from the later of when it was first seen archived and
   its last activity, or null for one that will not be deleted. */
function deleteDueAt(row, { days, on = true } = {}) {
  if (!on || !(days > 0) || !row || !row.archived || row.pinned) return null;
  const from = Math.max(+row.archivedAt || 0, +row.lastActiveAt || 0);
  return from > 0 ? from + days * DAY_MS : null;
}

function deleteDue(row, { days, on = true, now = Date.now() } = {}) {
  const at = deleteDueAt(row, { days, on });
  return at !== null && now >= at && !deleteBlocker(row);
}

/* Search: the title or branch holds the text, ignoring case; a query of four or more characters with no space also
   matches part of the id, which is how ids of every agent are searched (hex and hyphens, or OpenCode's ses_ ids). */
function matches(row, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (String(row.title || '').toLowerCase().includes(q) || String(row.branch || '').toLowerCase().includes(q)) return true;
  return q.length >= 4 && !/\s/.test(q) && String(row.sessionId || '').toLowerCase().includes(q);
}

module.exports = { dotOf, dialogOf, needsYou, runs, busy, stripeOf, unread, isOpen, slotOf, compare, sections, placesOf, passes, counts, archiveDue,
  deleteBlocker, deleteDueAt, deleteDue, matches, DAY_MS, DOTS, FILTERS };
