// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The session list's rules (src/session-rules.js).
 */
const path = require('path');

module.exports = async ({ eq, root }) => {
  const R = require(path.join(root, 'src', 'session-rules.js'));
  const DAY = R.DAY_MS, now = 1000 * DAY;
  const row = (o) => Object.assign({ key: o.sessionId || o.title, sourceId: 'codex', sessionId: o.title, title: o.title,
    lastActiveAt: now - DAY, activity: 'stopped' }, o);

  /* ── Dots ── */
  const dots = [
    row({ title: 'dialog', activity: 'waiting', waitingFor: { kind: 'permission', tool: 'Bash' } }),
    row({ title: 'dialog with a question too', activity: 'waiting', waitingFor: { kind: 'choice' }, asks: true }),
    row({ title: 'no reason', activity: 'waiting' }),
    row({ title: 'asked, stopped', asks: true }),
    row({ title: 'asked through the plan', activity: 'waiting', waitingFor: { kind: 'planQuestion' } }),
    row({ title: 'asked, still working', activity: 'working', asks: true }),
    row({ title: 'asked, background left', activity: 'background', asks: true }),
    row({ title: 'working', activity: 'working' }),
    row({ title: 'background', activity: 'background' }),
    row({ title: 'stopped' }),
  ].map((r) => [r.title, R.dotOf(r)]);
  eq(dots, [['dialog', 'red'], ['dialog with a question too', 'red'], ['no reason', 'red'], ['asked, stopped', 'red'],
    ['asked through the plan', 'red'], ['asked, still working', 'redRing'], ['asked, background left', 'redRing'],
    ['working', 'green'], ['background', 'greenRing'], ['stopped', '']],
  'a dialog waiting is red, as a plan question is, or a red ring while a turn or background work runs; then a turn is green, background work alone a green ring, and the rest have no dot');
  eq(R.DOTS.includes('blue'), false, 'no dot is blue: blue is the stripe of a conversation open in this window');
  eq([R.needsYou(row({ title: 'a', activity: 'waiting' })), R.needsYou(row({ title: 'b', asks: true, activity: 'working' })),
    R.needsYou(row({ title: 'c', activity: 'working' }))], [true, true, false], 'Needs you is both reds');
  eq([R.dialogOf(row({ title: 'a', activity: 'waiting', waitingFor: { kind: 'permission' } })), R.dialogOf(row({ title: 'b', activity: 'waiting', waitingFor: { kind: 'planQuestion' } })),
    R.dialogOf(row({ title: 'c', activity: 'waiting' })), R.dialogOf(row({ title: 'd', asks: true }))], [true, false, false, false],
  'a dialog is a wait for a reason other than a question in the plan');
  eq([R.passes(row({ title: 'a', activity: 'waiting' }), 'needs'), R.passes(row({ title: 'b', activity: 'waiting', detail: false }), 'needs'),
    R.counts([row({ title: 'a', activity: 'waiting' }), row({ title: 'b', activity: 'waiting', detail: false }), row({ title: 'c', asks: true })]).needs],
  [true, false, 2], 'a row whose state is not read yet draws no dot, so neither the filter nor the count has it');

  /* ── Stripes ── */
  eq([R.stripeOf(row({ title: 'a', here: true, elsewhere: [{ label: 'x' }], closedAt: 5 })),
    R.stripeOf(row({ title: 'b', elsewhere: [{ label: 'x' }], closedAt: 5 })), R.stripeOf(row({ title: 'c', closedAt: 5 })),
    R.stripeOf(row({ title: 'd', elsewhere: [] }))],
  ['here', 'elsewhere', 'closed', ''], 'the stripe is for open here first, then open elsewhere, then closed here lately');

  /* ── Unread ── */
  eq([R.unread(row({ title: 'a', lastReplyAt: 10, seenAt: 9 })), R.unread(row({ title: 'b', lastReplyAt: 10, seenAt: 10 })),
    R.unread(row({ title: 'c', lastReplyAt: 10, seenAt: 5, viewedAt: 12 })), R.unread(row({ title: 'd', lastReplyAt: 10, seenAt: 20, unreadMark: true })),
    R.unread(row({ title: 'e' }))],
  [true, false, false, true, false], 'a reply after the last one seen is unread, the agent\'s own viewed time counts as seen, and the mark wins');

  /* ── Sections and order ── */
  const groups = [{ id: 'g1', name: 'Plugins' }, { id: 'g2', name: 'Empty but made', made: true }, { id: 'g3', name: 'Empty' }];
  const rows = [
    row({ title: 'old pinned', lastActiveAt: now - 9 * DAY, pinned: true }),
    row({ title: 'new', lastActiveAt: now - DAY }),
    row({ title: 'newest', lastActiveAt: now - 60e3 }),
    row({ title: 'in group', group: 'g1', lastActiveAt: now - 3 * DAY }),
    row({ title: 'pinned in group', group: 'g1', pinned: true, lastActiveAt: now - 8 * DAY }),
    row({ title: 'archived', archived: true, group: 'g1' }),
    row({ title: 'lost group', group: 'gone' }),
    row({ title: 'closed early', closedAt: 1 }),
    row({ title: 'closed late', closedAt: 2 }),
    row({ title: 'closed and open again', closedAt: 3, here: true }),
  ];
  const out = R.sections(rows, { groups, recent: 10 });
  eq(out.map((s) => [s.key, s.rows.map((r) => r.title)]), [
    ['closed', ['closed late', 'closed early']],
    ['group:g1', ['in group', 'pinned in group']],
    ['group:g2', []],
    ['ungrouped', ['closed and open again', 'newest', 'closed early', 'closed late', 'lost group', 'new', 'old pinned']],
    ['archived', ['archived']],
  ], 'Recently closed, the groups in order (an empty one only if made here), Ungrouped and Archived; in a group or Ungrouped the open rows first, then the rest newest first, then by title, and a pin moves no row');
  eq(R.sections(rows, { groups, recent: 1 })[0].rows.map((r) => r.title), ['closed late'], 'Recently closed keeps only the newest, up to the number set');
  eq(R.sections([row({ title: 'closed first', closedAt: 10, lastActiveAt: now }), row({ title: 'closed last', closedAt: 20, lastActiveAt: now - 9 * DAY }),
    row({ title: 'archived first', archived: true, archivedAt: now - 5e6, lastActiveAt: now }),
    row({ title: 'archived last', archived: true, archivedAt: now - 1e6, lastActiveAt: now - 9 * DAY })], { groups: [], before: new Map([['closed', new Map()], ['archived', new Map()]]) })
    .filter((s) => s.key === 'closed' || s.key === 'archived').map((s) => s.rows.map((r) => r.title)),
  [['closed last', 'closed first'], ['archived last', 'archived first']],
  'Recently closed lists the latest closed first and Archived the latest archived first, whatever their last activity');

  /* ── The order in a group or Ungrouped ── */
  const hm = (h, m, s = 0) => new Date(2030, 0, 15, h, m, s).getTime();
  eq([R.slotOf(hm(10, 0)), R.slotOf(hm(10, 14, 59) + 999), R.slotOf(hm(10, 15)), R.slotOf(hm(10, 44, 30)), R.slotOf(0)],
    [hm(10, 0), hm(10, 0), hm(10, 15), hm(10, 30), 0], 'the local clock is cut into slots of 15 minutes: 10:00 to 10:14 is one, 10:15 starts the next');
  const ung = (list, opts) => R.sections(list, Object.assign({ groups: [] }, opts)).find((s) => s.key === 'ungrouped').rows.map((r) => r.title);
  eq(ung([row({ title: 'closed, newest', lastActiveAt: hm(10, 50) }), row({ title: 'closed, runs', activity: 'working', lastActiveAt: hm(10, 40) }),
    row({ title: 'closed, pinned', pinned: true, lastActiveAt: hm(9, 0) }), row({ title: 'here', here: true, lastActiveAt: hm(10, 5) }),
    row({ title: 'in another window', elsewhere: [{ kind: 'vscode', label: 'proj-b' }], lastActiveAt: hm(10, 20) }),
    row({ title: 'in a terminal', elsewhere: [{ kind: 'terminal', label: 'terminal pts/3' }], lastActiveAt: hm(9, 30) }),
    row({ title: 'here, pinned, runs', here: true, pinned: true, activity: 'working', lastActiveAt: hm(8, 0) }),
    row({ title: 'closed here lately', closedAt: 5, lastActiveAt: hm(10, 45) })]),
  ['in another window', 'here', 'in a terminal', 'here, pinned, runs', 'closed, newest', 'closed here lately', 'closed, runs', 'closed, pinned'],
  'rows open here or anywhere else come before the closed ones; a running row and a pinned one take their places by their last activity like any other');
  eq([row({ title: 'closed', lastActiveAt: hm(10, 50) }), row({ title: 'open', here: true, lastActiveAt: hm(9, 0) }), row({ title: 'open, newer', here: true, lastActiveAt: hm(9, 1) })]
    .sort(R.compare).map((r) => r.title), ['open, newer', 'open', 'closed'], 'compare puts open rows first, then goes by last activity, newest first');
  eq(ung([row({ title: 'd 9:59', here: true, lastActiveAt: hm(9, 59) }), row({ title: 'a 10:03', here: true, lastActiveAt: hm(10, 3) }),
    row({ title: 'c 10:16', here: true, lastActiveAt: hm(10, 16) }), row({ title: 'b 10:12', here: true, lastActiveAt: hm(10, 12) })]),
  ['c 10:16', 'b 10:12', 'a 10:03', 'd 9:59'], 'shown for the first time, the open rows go by slot, newest first, and within a slot by last activity');

  /* One list shown again and again: each showing keeps what the last one left. */
  const showing = (groupsNow = []) => {
    let before;
    return (list, key = 'ungrouped') => {
      const parts = R.sections(list, { groups: groupsNow, before });
      before = R.placesOf(parts);
      return parts.find((x) => x.key === key).rows.map((r) => r.title);
    };
  };
  const show = showing();
  const cv = (title, t, o) => row(Object.assign({ title, here: true, lastActiveAt: t }, o));
  eq(show([cv('a', hm(10, 3)), cv('b', hm(10, 12)), cv('c', hm(10, 16))]), ['c', 'b', 'a'], 'the first showing goes by last activity');
  eq(show([cv('a', hm(10, 14)), cv('b', hm(10, 12)), cv('c', hm(10, 28))]), ['c', 'b', 'a'],
    'a row whose last activity moves on within its slot keeps its place there, even past a row it was older than');
  eq(show([cv('a', hm(10, 14)), cv('b', hm(10, 20)), cv('c', hm(10, 28))]), ['b', 'c', 'a'],
    'a row whose last activity moves into a newer slot goes first in that slot, even before a row with newer activity');
  eq(show([cv('a', hm(10, 14)), cv('b', hm(10, 20)), cv('c', hm(10, 28)), cv('d', hm(10, 14, 30), { here: false, elsewhere: [{ kind: 'vscode', label: 'proj-b' }] })]),
    ['b', 'c', 'a', 'd'], 'a row just opened, here or elsewhere, goes last in the slot of its last activity, even after a row with older activity');
  eq(show([cv('a', hm(10, 14), { here: false }), cv('b', hm(10, 20)), cv('c', hm(10, 28)), cv('d', hm(10, 14, 30)), cv('e', hm(10, 40), { here: false })]),
    ['b', 'c', 'd', 'e', 'a'], 'a row closed goes down among the closed rows, by its last activity');
  eq(show([cv('a', hm(10, 14)), cv('b', hm(10, 20)), cv('c', hm(10, 28)), cv('d', hm(10, 14, 30)), cv('e', hm(10, 40), { here: false })]),
    ['b', 'c', 'd', 'a', 'e'], 'opened again, it counts as just opened: last in its slot, not back in its old place');
  eq(show([cv('a', hm(10, 14)), cv('b', hm(10, 20)), cv('c', hm(10, 28)), cv('d', hm(10, 14, 30)), cv('e', hm(10, 40), { here: false }),
    cv('n', hm(10, 25), { createdAt: hm(10, 24) })]), ['n', 'b', 'c', 'd', 'a', 'e'],
  'a conversation started within the slot of its last activity goes first in that slot, as a row moving up does, not last as a row just opened does');
  const shut = showing();
  shut([cv('x', hm(9, 0), { here: false }), cv('y', hm(9, 10), { here: false })]);
  eq(shut([cv('x', hm(9, 12), { here: false }), cv('y', hm(9, 10), { here: false })]), ['x', 'y'],
    'the closed rows go strictly by last activity, newest first, with no slots and nothing kept from the last showing');
  const moving = showing([{ id: 'g1', name: 'Plugins' }]);
  moving([cv('p', hm(10, 5), { group: 'g1' }), cv('q', hm(10, 1))]);
  eq(moving([cv('p', hm(10, 5)), cv('q', hm(10, 1))]), ['q', 'p'],
    'each group and Ungrouped keeps its own order: a row moved out of a group into Ungrouped is new there, and goes last in its slot');
  eq([...R.placesOf(R.sections([cv('o', hm(10, 5)), cv('s', hm(10, 6), { here: false }), cv('g', hm(10, 7), { group: 'g1' })], { groups: [{ id: 'g1', name: 'Plugins' }] }))]
    .map(([k, m]) => [k, [...m].map(([key, v]) => [key, v.slot, v.at])]),
  [['group:g1', [['g', hm(10, 0), 0]]], ['ungrouped', [['o', hm(10, 0), 0]]]],
  'what is kept for the next showing is, for each group and Ungrouped, the slot and place of each open row; nothing for Recently closed or Archived');

  /* ── Filters and counts ── */
  const mixed = [row({ title: 'a', here: true, pinned: true }), row({ title: 'b', activity: 'working' }), row({ title: 'c', activity: 'background', asks: true }),
    row({ title: 'd', activity: 'waiting' }), row({ title: 'e', pinned: true })];
  eq(R.counts(mixed), { all: 5, open: 1, running: 2, needs: 2, pinned: 2 },
    'the chips count All, Open (in this window), Running (a turn or background work), Needs you and Pinned');
  eq(mixed.filter((r) => R.passes(r, 'pinned')).map((r) => r.title), ['a', 'e'], 'Pinned keeps the pinned rows, open or not, and only those');

  /* ── Archiving on its own ── */
  const old = { lastActiveAt: now - 20 * DAY };
  const due = (o) => R.archiveDue(row(Object.assign({ title: 'x' }, old, o)), { days: 14, now, groups: new Set(['g1']) });
  eq([due({}), due({ lastActiveAt: now - 13 * DAY }), due({ here: true }), due({ elsewhere: [{ label: 'terminal' }] }),
    due({ activity: 'working' }), due({ activity: 'background' }), due({ activity: 'waiting' }), due({ asks: true }),
    due({ lastReplyAt: now, seenAt: 0 }), due({ group: 'g1' }), due({ group: 'deleted group' }), due({ pinned: true }), due({ archived: true }),
    R.archiveDue(row(Object.assign({ title: 'off' }, old)), { days: 0, now })],
  [true, false, false, false, false, false, false, false, false, false, true, false, false, false],
  'a conversation inactive for the days set is archived, unless it is open, running, waiting, asking, unread, grouped, pinned or archived already; 0 days turns this off');

  /* ── Deleting ── */
  const del = (o) => R.deleteBlocker(row(Object.assign({ title: 'x', archived: true }, o)));
  eq([del({}), del({ archived: false }), del({ pinned: true }), del({ here: true }), del({ elsewhere: [{ label: 'a terminal' }] }), del({ activity: 'working' })],
    ['', 'only an archived conversation can be deleted', 'it is pinned', 'it is open in this window', 'it is open in a terminal', 'it is running'],
    'only an archived conversation that is not pinned, open anywhere or running can be deleted, and the list says why not');
  const at = (o) => R.deleteDueAt(row(Object.assign({ title: 'x', archived: true }, o)), { days: 90 });
  eq([at({ archivedAt: now - 100 * DAY, lastActiveAt: now - 200 * DAY }), at({ archivedAt: now - 100 * DAY, lastActiveAt: now - 10 * DAY }),
    at({ archived: false }), at({ pinned: true }), R.deleteDueAt(row({ title: 'off', archived: true, archivedAt: 1 }), { days: 90, on: false })],
  [now - 10 * DAY, now + 80 * DAY, null, null, null],
  'deleting on its own counts from the later of when it was first seen archived and its last activity; never for a conversation that is not archived, is pinned, or when deleting is off');
  eq([R.deleteDue(row({ title: 'a', archived: true, archivedAt: now - 91 * DAY, lastActiveAt: now - 91 * DAY }), { days: 90, now }),
    R.deleteDue(row({ title: 'b', archived: true, archivedAt: now - 91 * DAY, lastActiveAt: now - 91 * DAY, here: true }), { days: 90, now })],
  [true, false], 'a conversation that is due is deleted only if nothing blocks it');

  /* ── Search ── */
  const s = row({ title: 'Fix the Login', sessionId: '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000', branch: 'feature/auth' });
  const o = row({ title: 'x', sessionId: 'ses_df3c28ab2ffe0TYFbXAnoBpqy6' });
  eq([R.matches(s, 'login'), R.matches(s, 'AUTH'), R.matches(s, 'bbbb-7c'), R.matches(s, 'bbb'), R.matches(o, 'TYFbX'), R.matches(s, 'nothing'), R.matches(s, '')],
    [true, true, true, false, true, false, true], 'search matches the title or branch in any case, and four or more characters of any agent\'s id');
};
