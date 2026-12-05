// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What the session list keeps for a project (src/session-store.js), with two stores on one file standing in for two
 * windows.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp, root, wait }) => {
  const S = require(path.join(root, 'src', 'session-store.js'));
  const dir = tmp('session-store');
  let clock = 1000;
  const now = () => clock;
  const { key } = S.projectOf(['/w/proj'], undefined);
  eq([S.projectOf(['/w/proj']).key === S.projectOf(['/w/proj', '/w/other']).key, S.projectOf(['/w/proj']).key === S.projectOf(['/w/proj'], '/w/a.code-workspace').key,
    S.projectOf([], undefined).label], [true, false, '(no folder)'], 'a project is its first folder, or its saved workspace file when there is one');

  const a = S.createStore({ dir, key, now, label: 'proj' }), b = S.createStore({ dir, key, now });
  const A = ['codex', 't-a'], B = ['claude-code', 's-b'];
  const g = a.newGroup('  Plugins   work ');
  a.setGroup([A], g);
  eq([a.record(...A).group, a.groups().map((x) => x.name)], [g, ['Plugins work']], 'a change shows in its own window before it is written');
  a.flush();
  clock = 2000; b.setGroup([B], g); b.pin([B], true); b.flush();
  clock = 3000; a.color([A], 'green'); a.color([B], 'not a colour'); a.flush();
  eq([b.record(...A), b.record(...B)].map((r) => [r.group, r.pinned, r.color]), [[g, false, 'green'], [g, true, null]],
    'both windows\' changes are kept, and an unknown colour name clears the colour');

  /* The same field from both: the later change wins, whichever is written last. */
  clock = 5000; b.color([A], 'red');
  clock = 4000; a.color([A], 'blue');
  b.flush(); a.flush();
  eq(a.record(...A).color, 'red', 'the change made last wins, whichever window writes last');

  /* The newest reply seen only moves forward; an unread mark lasts until the conversation is seen again. */
  a.seen(...A, 900); b.seen(...A, 700); a.flush(); b.flush();
  clock = 6000; a.markUnread([A], true); a.flush();
  const marked = [b.record(...A).seenAt, b.record(...A).unreadMark];
  clock = 7000; b.seen(...A, 950); b.flush();
  eq([marked, [a.record(...A).seenAt, a.record(...A).unreadMark]], [[900, true], [950, false]],
    'the newest reply seen only moves forward; marking unread holds until the conversation is seen again');

  /* Archiving. */
  clock = 8000; a.archive([B], true); a.flush();
  const archived = b.record(...B);
  clock = 9000; a.archive([B], true); a.flush();
  clock = 10000; b.archive([A], true, { since: 777, keepPin: true }); b.pin([A], true); b.flush();
  clock = 11000; b.archive([A], true, { keepPin: true }); b.flush();
  eq([[archived.archived, archived.archivedAt, archived.group, archived.pinned], a.record(...B).archivedAt, [a.record(...A).archivedAt, a.record(...A).pinned]],
    [[true, 8000, null, false], 8000, [777, true]],
    'archiving takes a conversation out of its group and unpins it, and keeps when it was first archived; an import can set that time and keep the pin');
  clock = 12000; a.archive([B], false); a.flush();
  eq([b.record(...B).archived, b.record(...B).archivedAt, b.record(...B).group], [false, 0, null], 'unarchiving puts it in no group');

  /* Groups: rename, order, delete. */
  const g2 = b.newGroup('Second'), g3 = b.newGroup('Third'); b.flush();
  a.moveGroup(g3, g); a.renameGroup(g2, 'Renamed'); a.flush();
  eq(b.groups().map((x) => x.name), ['Third', 'Plugins work', 'Renamed'], 'groups keep the order the user put them in, and their new names');
  const C = ['opencode', 'ses_c'];
  a.setGroup([C], g); a.flush();
  clock = 13000; b.deleteGroup(g); b.flush();
  clock = 12500; a.renameGroup(g, 'Back from the dead'); a.flush();
  eq([a.groups().map((x) => x.name), a.groupKnown(g), a.record(...C).group], [['Third', 'Renamed'], true, g],
    'a deleted group stays deleted even through an older rename, and its conversations keep its id, which reads as no group');
  eq([a.renameGroup(g2, '   '), b.groups().length], [false, 2], 'a group needs a name');

  /* A lock left behind by a window that died. */
  fs.mkdirSync(path.join(dir, `${key}.json.lock`));
  clock = 14000; a.pin([['opencode', 'ses_x']], true);
  const blocked = a.flush();
  fs.utimesSync(path.join(dir, `${key}.json.lock`), new Date(0), new Date(0));
  clock = 14000 + S.LOCK_STALE_MS + 1000;
  await wait(S.LOCK_STALE_MS > 0 ? 150 : 0);
  eq([blocked, a.pending(), b.record('opencode', 'ses_x').pinned], [false, 0, true],
    'a write waits while another holds the lock, and takes over a lock older than LOCK_STALE_MS');

  let may = false;
  const ro = S.createStore({ dir, key: 'readonly0000000a', now, writable: () => may });
  ro.pin([['codex', 'ro']], true);
  const held = [ro.flush(), ro.record('codex', 'ro').pinned, fs.existsSync(path.join(dir, 'readonly0000000a.json'))];
  may = true;
  eq([held, ro.flush(), fs.existsSync(path.join(dir, 'readonly0000000a.json'))], [[false, true, false], true, true],
    'while writing is not allowed, as in Restricted Mode, a change shows only in this window and is written once it is allowed');
  ro.dispose();
  eq(b.keys().map((k) => k.join('/')).sort(), ['claude-code/s-b', 'codex/t-a', 'opencode/ses_c', 'opencode/ses_x'], 'keys() lists every conversation the store holds data for');
  a.markImported('codex'); a.swept(); a.flush();
  eq([b.imported('codex') > 0, b.imported('claude-code'), b.sweepAt() > 0], [true, 0, true], 'it records which sources were imported and when the list last swept');

  /* A build of the list reads every row's record in one synchronous run. */
  const statSync = fs.statSync;
  let stats = 0;
  fs.statSync = function (p, ...rest) { if (p === a.file) stats++; return statSync.call(this, p, ...rest); };
  try {
    await wait(0);
    for (let i = 0; i < 200; i++) { a.record(...A); a.since(); }
    const oneRun = stats;
    /* Another process writes the file as a store does: a new file renamed into place. */
    const d = JSON.parse(fs.readFileSync(a.file, 'utf8'));
    d.s[S.keyOf(...A)].p = [false, 15000];
    fs.writeFileSync(a.file + '.other', JSON.stringify(d));
    fs.renameSync(a.file + '.other', a.file);
    const sameRun = a.record(...A).pinned;
    await wait(0);
    const nextRun = a.record(...A).pinned;
    clock = 16000; b.pin([A], true); b.flush();
    eq([oneRun, sameRun, nextRun, a.record(...A).pinned], [1, true, false, true],
      'one run of reads looks at the file once; another process\'s write shows in the next run, a write from this process at once');
  } finally { fs.statSync = statSync; }
  const parse = JSON.parse;
  let parses = 0;
  const shut = S.createStore({ dir, key, now, writable: () => false });
  shut.pin([['codex', 'shut']], true);
  shut.record('codex', 'shut');
  JSON.parse = function (...args) { parses++; return parse.apply(this, args); };
  let seen;
  try {
    shut.color([['codex', 'shut']], 'red');
    seen = [shut.record('codex', 'shut').pinned, shut.record('codex', 'shut').color];
    for (let i = 0; i < 200; i++) shut.record('codex', 'shut');
    shut.color([['codex', 'shut']], 'blue');
    for (let i = 0; i < 200; i++) shut.record('codex', 'shut');
    seen.push(shut.record('codex', 'shut').color);
  } finally { JSON.parse = parse; }
  eq([seen, parses], [[true, 'red', 'blue'], 2],
    'while changes wait to be written, they are applied to one copy per change rather than one per read');
  shut.dispose();

  /* Forgetting a conversation removes its record. A window that had not seen the removal and later changes that
     conversation writes a record holding only the change. */
  {
    const fdir = tmp('session-store-forget');
    const x = S.createStore({ dir: fdir, key, now }), y = S.createStore({ dir: fdir, key, now });
    const C = ['codex', 'gone'], D = ['codex', 'stays'];
    clock = 20000; x.archive([C, D], true); x.pin([D], true); x.color([C], 'red'); x.flush();
    clock = 21000; x.forget([C]); x.flush();
    const after = [y.keys().map((k) => k[1]).sort(), y.record(...C).archived, y.record(...C).color, y.record(...D).archived];
    clock = 21500; y.markUnread([C], true); y.flush();
    const raw = JSON.parse(fs.readFileSync(x.file, 'utf8')).s[S.keyOf(...C)];
    eq([after, Object.keys(raw), x.record(...C).archived, x.record(...C).unreadMark], [[['stays'], false, null, true], ['u'], false, true],
      'forgetting a conversation removes its whole record and leaves the others; a later change from another window brings back only that change');
    x.dispose(); y.dispose();
  }
  a.dispose(); b.dispose();
};
