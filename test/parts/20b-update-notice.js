// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A later version of this extension installed while a window runs an earlier one (src/update-notice.js).
 *
 * The editor neither restarts this extension nor fires vscode.extensions.onDidChange in that window, for an update from
 * the Extensions view or from the command line. What changes is its list of installed extensions, extensions.json,
 * which it replaces rather than writes in place; the module watches that one file and offers a reload once for each
 * later version it lists. The host doing it in a stand-in editor, and in Restricted Mode, is in 20-activate.js.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ note, eq, tmp, root }) => {
  const un = require(path.join(root, 'src', 'update-notice'));
  const ID = 'xnervwang.agent-plus';
  const entry = (version, id = ID) => ({ identifier: { id }, version, relativeLocation: `${id}-${version}` });
  eq([un.older('1.16.2', '1.17.0'), un.older('1.9.0', '1.10.0'), un.older('1.17.0', '1.17.0'), un.older('1.17.1', '1.17.0'),
    un.older('1.17', '1.17.0'), un.older('1.17.0', '1.17'), un.older('1.17.0', '1.17.0-beta'), un.older('', '1.0.0')],
  [true, true, false, false, false, false, false, false],
  'versions compare number by number (1.9.0 is behind 1.10.0), a missing last number counts as 0, and a version of another form is never behind or ahead');

  const toldBefore = new Set(['1.17.5']);
  const cases = [
    ['a later version installed', [entry('1.17.1')], '1.17.1'],
    ['the same version installed again', [entry('1.17.0')], ''],
    ['an earlier version installed in its place', [entry('1.16.2')], ''],
    ['uninstalled, its entry gone', [entry('0.1.0', 'xnervwang.codex-plus')], ''],
    ['a later version told already', [entry('1.17.5')], ''],
    ['two entries of it, and another extension of a higher version', [entry('1.17.1'), entry('1.18.0'), entry('9.0.0', 'other.thing')], '1.18.0'],
    ['its id in other letter cases', [{ identifier: { id: 'XnervWang.Agent-Plus' }, version: '1.17.2' }], '1.17.2'],
    ['a list that is not one', { version: '9.0.0' }, ''],
  ];
  eq(cases.map(([, list]) => un.toTell(list, ID, '1.17.0', toldBefore)), cases.map(([, , want]) => want),
    'a window running 1.17.0 is told of ' + cases.map(([what, , want]) => `${what}: ${want || 'nothing'}`).join('; '));

  /* The list of the profile the window runs: a profile other than the default keeps its own beside its global storage. */
  {
    const dir = tmp('update-list');
    const user = path.join(dir, 'User'), exts = path.join(dir, 'exts'), mine = path.join(exts, `${ID}-1.17.0`);
    for (const p of ['p1', 'p2']) fs.mkdirSync(path.join(user, 'profiles', p, 'globalStorage', ID), { recursive: true });
    fs.writeFileSync(path.join(user, 'profiles', 'p1', 'extensions.json'), '[]');
    eq([un.listFile(mine, path.join(user, 'globalStorage', ID)), un.listFile(mine, path.join(user, 'profiles', 'p1', 'globalStorage', ID)),
      un.listFile(mine, path.join(user, 'profiles', 'p2', 'globalStorage', ID))],
    [path.join(exts, 'extensions.json'), path.join(user, 'profiles', 'p1', 'extensions.json'), path.join(exts, 'extensions.json')],
    'the default profile reads the extensions.json beside the installs; another profile reads its own, or the default one when it has none (it shares the default profile\'s extensions)');
  }

  /* The watch and its reads, with the file system and the clock stood in for. */
  const stand = () => {
    const s = { armed: [], closed: 0, reads: 0, offered: [], logs: [], timers: [], text: '[]', refuse: '' };
    s.watch = (file, opts, fn) => {
      if (s.refuse) { const e = new Error(`${s.refuse}: refused`); e.code = s.refuse; throw e; }
      const w = { file, opts, fn, close() { s.closed++; } };
      s.armed.push(w);
      return w;
    };
    s.later = (fn) => { s.timers.push(fn); return fn; };
    s.cancel = (t) => { s.timers = s.timers.filter((x) => x !== t); };
    /* A file the watch finds missing is missing for a read too. */
    s.read = () => {
      s.reads++;
      if (s.refuse === 'ENOENT') { const e = new Error('ENOENT: no such file'); e.code = 'ENOENT'; throw e; }
      return s.text;
    };
    s.fire = (...events) => { const w = s.armed[s.armed.length - 1]; for (const e of events) w.fn(e, 'extensions.json'); };
    s.settle = () => { for (const f of s.timers.splice(0)) f(); };
    s.set = (...versions) => { s.text = JSON.stringify(versions.map((v) => entry(v))); };
    s.make = (running = '1.17.0') => un.create({ file: '/x/exts/extensions.json', id: ID, running, offer: (v) => s.offered.push(v),
      log: (m) => s.logs.push(m), watch: s.watch, read: s.read, later: s.later, cancel: s.cancel });
    return s;
  };
  {
    const s = stand();
    s.set('1.17.0');
    const n = s.make();
    const atStart = [s.reads, s.offered.length];
    s.set('1.17.1');
    const r0 = s.reads;
    s.fire('change', 'change', 'change');
    const beforeSettle = s.reads - r0;
    s.settle();
    const burst = s.reads - r0;
    s.fire('change');
    s.settle();
    const sameAgain = s.offered.length;
    s.set('1.17.2');
    s.fire('change', 'rename', 'rename');
    s.settle();
    const afterReplace = [s.armed.length, s.closed];
    s.set('1.16.2'); s.fire('change'); s.settle();
    s.text = '[]'; s.fire('rename'); s.settle();
    s.set('1.17.0'); s.fire('change'); s.settle();
    s.text = '[{"identifier":{"id":"xnervwang.agent'; s.fire('change'); s.settle();
    s.set('1.17.2'); s.fire('change'); s.settle();
    s.set('1.18.0'); s.fire('change'); s.settle();
    n.dispose();
    const closedAtEnd = s.closed;
    s.set('1.19.0'); s.fire('change'); s.settle();
    eq([atStart, beforeSettle, burst, sameAgain, afterReplace, s.offered, [...new Set(s.armed.map((w) => w.file))], s.armed[0].opts.persistent,
      closedAtEnd, n.watching(), n.told()],
    [[1, 0], 0, 1, 1, [2, 1], ['1.17.1', '1.17.2', '1.18.0'], ['/x/exts/extensions.json'], false, 3, false, ['1.17.1', '1.17.2', '1.18.0']],
    'the one file watched is extensions.json itself, read once at the start and once for a burst of changes after it settles; a later version is '
      + 'offered once, a write that replaced the file sets the watch again on the new one, which hears the next change; an earlier version, '
      + 'an uninstall, the same version again, a file read halfway through a write and a version told already offer nothing; nothing is heard once disposed');
  }

  /* A machine that refuses the watch, and a replaced file that is not back yet when the watch is set again. */
  {
    const refusedAtStart = stand();
    refusedAtStart.refuse = 'EMFILE';
    refusedAtStart.set('1.17.1');
    const r = refusedAtStart.make();
    const back = stand();
    back.set('1.17.0');
    back.make();
    back.refuse = 'ENOENT';
    back.set('1.17.1');
    back.fire('rename');
    back.settle();
    back.settle();
    const whileGone = [back.armed.length, back.offered.length];
    back.refuse = '';
    back.settle();
    const gone = stand();
    gone.set('1.17.0');
    gone.make();
    gone.refuse = 'ENOENT';
    gone.fire('rename');
    for (let i = 0; i < 10; i++) gone.settle();
    eq([r.watching(), refusedAtStart.offered, refusedAtStart.logs.filter((l) => /EMFILE/.test(l)).length, whileGone, back.armed.length, back.offered,
      gone.armed.length, gone.timers.length, gone.logs.filter((l) => /ENOENT/.test(l)).length],
    [false, ['1.17.1'], 1, [1, 0], 2, ['1.17.1'], 1, 0, 1],
    'a watch the machine refuses is logged once and the list is still read at the start; a replaced file not back yet is watched again a moment '
      + 'later, and after five tries the watch is given up with one line in the log');
  }

  /* The same with fs.watch on a real file: replaced twice by a rename, as the editor writes it, and once written in place. */
  {
    const dir = tmp('update-watch');
    const file = path.join(dir, 'extensions.json');
    const put = (version, inPlace) => {
      const text = JSON.stringify([entry(version), entry('0.1.0', 'xnervwang.codex-plus')]);
      if (inPlace) { fs.writeFileSync(file, text); return; }
      fs.writeFileSync(file + '.vsctmp', text);
      fs.renameSync(file + '.vsctmp', file);
    };
    const pause = (ms) => new Promise((res) => setTimeout(res, ms));
    put('1.17.0');
    const offered = [], logs = [];
    const w = un.create({ file, id: ID, running: '1.17.0', offer: (v) => offered.push(v), log: (m) => logs.push(m), settleMs: 100 });
    /* fs.watch on macOS starts watching when the event loop next polls, so a change made before then is not seen. */
    await pause(200);
    const steps = [];
    for (const [v, inPlace] of [['1.17.1'], ['1.17.2'], ['1.17.2', true], ['1.18.0', true], ['1.16.9']]) {
      put(v, inPlace);
      await pause(700);
      steps.push(offered.join(' '));
    }
    w.dispose();
    const refused = (logs.find((l) => /\b(?:EMFILE|ENOSPC)\b/.test(l)) || '').match(/\b(?:EMFILE|ENOSPC)\b/);
    if (refused) note(`the watch on extensions.json was not checked with a real file: this machine refused to watch another file (${refused[0]})`);
    else eq(steps, ['1.17.1', '1.17.1 1.17.2', '1.17.1 1.17.2', '1.17.1 1.17.2 1.18.0', '1.17.1 1.17.2 1.18.0'],
      'on a real file, each later version is offered once, also after the file was replaced twice and when it is written in place; an earlier one is not');
  }

  /* In src/host.js: the list of the window's profile, this build's version, and a reload offered with the version. */
  const hostText = fs.readFileSync(path.join(root, 'src', 'host.js'), 'utf8');
  eq([/updates = updateNotice\.create\(\{\s*file: updateNotice\.listFile\(context\.extensionPath, context\.globalStorageUri\.fsPath\), id: dependents\.SELF, running,\s*offer: \(version\) => offerReload\(`Agent Plus \$\{version\} is installed\. Reload the window once to start it; until then this window runs \$\{running\}\.`\)/.test(hostText),
    /onDidChange\([^)]*update/i.test(hostText)],
  [true, false],
  'the host watches the list of the window\'s profile for a version later than its own and offers a reload naming it, and does not wait for an extensions event, which the editor does not send');
};
