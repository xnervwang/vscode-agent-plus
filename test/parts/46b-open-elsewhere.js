// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Opening a conversation through a source (src/views.js): a window takes another window's request to open a
 * conversation when its source's `shows` says the window shows it; when no window has the conversation, the message
 * that says so has an Open it here button if the source lists `openHere` in its features.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const viewOptions = { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 300, attentionMs: 20 };
  const S = '01a10000-0000-7000-8000-000000000002';
  {
    const b = boot(root, tmp, { viewOptions });
    const revealed = [], here = [];
    b.control.state.answers.push(['is not open in any VS Code window', 'Open it here']);
    b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['openHere'], listConversations: async () => [],
      reveal: async (id) => { revealed.push(id); return false; }, openHere: async (id, row) => { here.push([id, row.title]); return true; } });
    await wait(60);
    await b.control.state.handlers['agentPlus.openConversation']({ sourceId: 'codex', sessionId: S, title: 'Galaxy', cwd: '/w' });
    for (let i = 0; i < 100 && !here.length; i++) await wait(20);
    eq([revealed, b.control.state.said.filter((m) => /not open in any/.test(m.message)).map((m) => [m.message, m.buttons]), here],
      [[S], [['"Galaxy" is not open in any VS Code window on this machine.', ['Open it here']]], [[S, 'Galaxy']]],
      'when no window has the conversation, the message offers Open it here for a source with openHere, and choosing it opens the conversation in this window');
    b.close();
  }
  {
    const b = boot(root, tmp, { viewOptions });
    const revealed = [];
    b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['shows'], listConversations: async () => [],
      shows: (id) => id === S, reveal: async (id) => { revealed.push(id); return true; } });
    await wait(60);
    const dir = path.join(b.home, 'open');
    fs.mkdirSync(dir, { recursive: true });
    const id = `${Date.now().toString(36)}-0badcafe`;
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ format: 1, at: Date.now(), from: 'other-00000000', sourceId: 'codex',
      sessionId: S, title: 'Galaxy', cwd: '/w' }));
    for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, id + '.done')); i++) await wait(20);
    eq([fs.existsSync(path.join(dir, id + '.done')), revealed], [true, [S]],
      'a window whose source shows the conversation outside a tab takes another window\'s request to open it, and reveals it in that window');
    b.close();
  }
  {
    const windows = require(path.join(root, 'src', 'session-windows.js'));
    const b = boot(root, tmp, { viewOptions: Object.assign({}, viewOptions, { openWaitMs: 5000 }) });
    const plan = tmp('windowless-plan');
    const own = path.join(plan, windows.WINDOWS_DIR, `${process.pid}.json`);
    fs.mkdirSync(path.dirname(own), { recursive: true });
    const entry = (pageAt) => fs.writeFileSync(own, JSON.stringify({ pid: process.pid, at: Date.now(), name: 'here', sessions: [S], pageAt }));
    entry(Date.now() - windows.NO_PAGE_MS - 60000);
    const revealed = [];
    b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['shows'], listConversations: async () => [], planDir: () => plan,
      shows: (id) => id === S, reveal: async (id) => { revealed.push(id); return true; } });
    await wait(60);
    const dir = path.join(b.home, 'open');
    fs.mkdirSync(dir, { recursive: true });
    const id = `${Date.now().toString(36)}-0badf00d`;
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ format: 1, at: Date.now(), from: 'other-00000000', sourceId: 'codex',
      sessionId: S, title: 'Galaxy', cwd: '/w' }));
    await wait(600);
    eq([fs.existsSync(path.join(dir, id + '.json')), fs.existsSync(path.join(dir, id + '.done')), revealed], [true, false, []],
      'a window whose own entry has a pageAt older than NO_PAGE_MS does not take a request to open that source\'s conversation');
    entry(Date.now());
    const again = `${Date.now().toString(36)}-0badbeef`;
    fs.writeFileSync(path.join(dir, again + '.json'), JSON.stringify({ format: 1, at: Date.now(), from: 'other-00000000', sourceId: 'codex',
      sessionId: S, title: 'Galaxy', cwd: '/w' }));
    const done = (n) => fs.existsSync(path.join(dir, n + '.done'));
    for (let i = 0; i < 200 && !(done(id) && done(again)); i++) await wait(20);
    eq([done(id), done(again), revealed], [true, true, [S, S]],
      'once its page reports in again, the window takes both waiting requests and reveals the conversation for each');
    b.close();
    const elsewhere = (now) => [...windows.elsewhere([{ sourceId: 'codex', planDir: plan }], { self: -1, now, alive: () => true }).keys()];
    entry(Date.now() - windows.NO_PAGE_MS - 60000);
    eq([elsewhere(Date.now()), windows.drawnHere(plan, { pid: process.pid })], [[], false],
      'the session list counts no conversation as open in a window whose pageAt is older than NO_PAGE_MS, and drawnHere() is false for that window');
    entry(Date.now());
    eq([elsewhere(Date.now()), windows.drawnHere(plan, { pid: process.pid })], [[JSON.stringify(['codex', S])], true],
      'with its page reporting in, the same window shows the conversation to the others again');
    fs.writeFileSync(own, JSON.stringify({ pid: process.pid, at: Date.now(), name: 'older build', sessions: [S] }));
    eq([elsewhere(Date.now()), windows.drawnHere(plan, { pid: process.pid })], [[JSON.stringify(['codex', S])], true],
      'an entry from an older build, which has no pageAt, counts as drawn');
    const other = (pid, extra) => fs.writeFileSync(path.join(plan, windows.WINDOWS_DIR, `${pid}.json`),
      JSON.stringify(Object.assign({ pid, at: Date.now(), sessions: [] }, extra)));
    const silent = Date.now() - windows.NO_PAGE_MS - 60000;
    entry(silent);
    other(424201, {});
    other(424202, { pageAt: silent + 1000 });
    other(424203, { pageAt: silent - 1000 });
    other(424204, { at: Date.now() - windows.STALE_MS - 1000 });
    const later = (pids, alive = () => true) => windows.seenLater(plan, pids, { pid: process.pid, alive });
    eq([later([424201]), later([424202]), later([424203]), later([424204]), later([424205]), later([424201], () => false), later([424203, 424202]), later([])],
      [true, true, false, false, false, false, true, false],
      'seenLater() is true for another window whose current entry has no pageAt or a later one than this window\'s, and false for an earlier one, an entry too old, no entry, or a process that is gone');
  }
};
