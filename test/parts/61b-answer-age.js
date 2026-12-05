// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The Answer view's row line says how long ago its question was asked. A pass of the Conversations tree that finds the
 * question unchanged redraws the page only once that wording would change, also for a question no longer asked.
 */
const path = require('path');

module.exports = async ({ eq, root }) => {
  const { AnswerView } = require(path.join(root, 'src', 'answer-view.js'));
  let ago = '1m';
  const posted = [];
  const v = new AnswerView({ send() {}, open() {}, age: () => ago, clock: () => '10:00' });
  v.setLanguage('en');
  v.resolveWebviewView({ webview: { options: {}, html: '', postMessage: (m) => posted.push(m), onDidReceiveMessage() {} }, onDidDispose() {} });
  const q = { sourceId: 'codex', sessionId: 'S', row: '1', rowTitle: 'Pick the branch', question: 'Main or hotfix?', since: 1000, running: true };
  v.show(q);
  const shows = () => posted.filter((m) => m.type === 'show');
  const same = (k) => Object.assign({}, q, { key: k });

  const before = shows().length;
  v.revise(same);
  const unchanged = shows().length - before;
  ago = '3m';
  v.revise(same);
  const later = shows().slice(before);
  v.revise(same);
  const again = shows().length - before;
  eq([unchanged, later.map((m) => /asked 3m ago/.test(m.row)), again], [0, [true], 1],
    'an unchanged question is not redrawn until its asked time would read differently, and then once');

  v.revise(() => null);
  const gone = shows().length;
  v.revise(() => null);
  ago = '5m';
  v.revise(() => null);
  const after = shows().slice(gone);
  eq([v.current.gone, after.map((m) => /asked 5m ago/.test(m.row) && m.can === false)], [true, [true]],
    'a question no longer asked is redrawn when its asked time would read differently, and still takes no answer');
};
