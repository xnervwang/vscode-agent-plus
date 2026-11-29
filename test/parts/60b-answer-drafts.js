// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A supervisor's suggested answer, through answerDraft(): it becomes the question's draft in the Answer view, which then
 * shows it; a draft the user typed or changed is never replaced; a row that is not asking takes none; the suggestion
 * goes once its row stops asking that question, unless the user changed it; sending makes it the user's own; and the
 * page shows who suggested it only while the box holds the suggestion as it came.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

/* The Answer view's page script against a stand-in document, enough for the box, the hint and its messages. */
function runPage(html) {
  const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
  const make = () => ({
    children: [], style: {}, className: '', listeners: {}, value: '', disabled: false, open: false, own: '', placeholder: '',
    get textContent() { return this.own + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this.own = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    setAttribute() {},
    focus() {},
  });
  const els = {};
  for (const m of html.matchAll(/id="([\w-]+)"/g)) els[m[1]] = make();
  const document = { getElementById: (id) => els[id], createElement: make, createTextNode: (t) => Object.assign(make(), { own: String(t) }) };
  const heard = [], sent = [];
  const window = { addEventListener: (type, fn) => heard.push(fn) };
  new Function('acquireVsCodeApi', 'document', 'window', 'Intl', script)(() => ({ postMessage: (m) => sent.push(m) }), document, window, Intl);
  const fire = (el, type) => (el.listeners[type] || []).forEach((fn) => fn({ preventDefault() {} }));
  return { els, sent, post: (data) => heard.forEach((fn) => fn({ data })), fire };
}

module.exports = async ({ eq, tmp, root, wait }) => {
  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9 } });
  const { vscode, control } = b;
  const ws = tmp('ws-drafts');
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  const plans = tmp('plans-drafts');
  const ask = (question) => ({ title: 'Merge', state: 'waiting', waitingOn: 'user', question });
  const write = (id, nodes) => fs.writeFileSync(path.join(plans, id + '.json'), JSON.stringify({ nodes }));
  write('S', [ask('Merge it?'), { title: 'Later', state: 'todo' }]);
  write('T', [ask('Ship it?')]);
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
    listConversations: async () => [{ sessionId: 'S', title: 'Task', cwd: ws, state: 'idle' }, { sessionId: 'T', title: 'Other', cwd: ws, state: 'idle' }],
    canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) });
  await wait(80);
  const view = control.state.webviews['agentPlus.answer'];
  const posted = [];
  view.resolveWebviewView({ webview: { options: {}, html: '', postMessage: (m) => posted.push(m), onDidReceiveMessage: () => {} }, onDidDispose() {} });
  const draft = (row, text, sessionId = 'S', extra = {}) => b.api.answerDraft(Object.assign({ sourceId: 'codex', sessionId, row, text, from: 'Lead' }, extra));
  const shown = () => posted.filter((m) => m.type === 'show').pop();

  const r1 = await draft('1', 'Yes, merge.');
  const key = view.current.key;
  eq([r1.outcome, Object.isFrozen(r1), view.drafts.get(key), shown().draft, shown().suggested, /Lead/.test(shown().suggestedBy), shown().question],
    ['drafted', true, 'Yes, merge.', 'Yes, merge.', 'Yes, merge.', true, 'Merge it?'],
    'a suggestion becomes the question\'s draft, and the Answer view shows that question with it and who suggested it');
  const r2 = await draft('1', 'Yes, merge it now.');
  eq([r2.outcome, view.drafts.get(key), posted.filter((m) => m.type === 'suggest').pop()],
    ['drafted', 'Yes, merge it now.', { type: 'suggest', key, text: 'Yes, merge it now.', old: 'Yes, merge.' }],
    'a later suggestion replaces one the user has not changed, and the page is told what the box held before');
  view.receive({ type: 'draft', key, text: 'Yes, merge after the tests pass.' });
  const r3 = await draft('1', 'No.');
  eq([r3.outcome, view.drafts.get(key)], ['kept', 'Yes, merge after the tests pass.'], 'a draft the user changed is never replaced');
  view.receive({ type: 'draft', key, text: '' });
  eq((await draft('1', 'No.')).outcome, 'kept', 'nor one the user cleared');

  eq([(await draft('2', 'Fine.')).outcome, (await draft('9', 'Fine.')).outcome, (await draft('x', 'Fine.')).outcome,
    (await draft('1', '   ')).outcome, (await b.api.answerDraft({ sourceId: 'nobody', sessionId: 'S', row: '1', text: 'a' })).outcome],
  ['notAsked', 'notAsked', 'notReceived', 'notReceived', 'notAsked'],
  'a row not waiting for the user, a missing row, a malformed row, no text and an unknown source take no suggestion');

  /* Another question, suggested and left as it came, then answered somewhere else. */
  const r4 = await draft('1', 'Ship it.', 'T');
  const keyT = view.current.key;
  view.prune((k) => (k === keyT ? null : { question: k === key ? 'Merge it?' : '' }));
  eq([r4.outcome, view.drafts.get(keyT), view.suggested.has(keyT), posted.filter((m) => m.type === 'clear').pop()],
    ['drafted', '', false, { type: 'clear', key: keyT, text: 'Ship it.' }],
    'once its row stops asking, an unchanged suggestion goes and the box on screen is cleared');
  view.drafts.set(keyT, '');
  await draft('1', 'Ship it.', 'T');
  view.receive({ type: 'draft', key: keyT, text: 'Ship it on Monday.' });
  view.prune(() => ({ question: 'Ship it later?' }));
  eq([view.drafts.get(keyT), view.suggested.has(keyT)], ['Ship it on Monday.', false],
    'a reworded question drops the suggestion, but the text the user changed stays theirs');

  /* Sent as it came, it is the user's answer: nothing marks it as the supervisor's any more. */
  view.drafts.set(keyT, '');
  write('T', [ask('Ship it later?')]);
  await draft('1', 'Ship it later.', 'T');
  view.receive({ type: 'send', key: view.current.key, text: 'Ship it later.' });
  await wait(150);
  eq(view.suggested.has(view.current.key), false, 'sending makes the suggestion the user\'s own answer');

  /* The status line says how the last answer went; a new suggestion is not that answer. */
  const keyS = view.current.key;
  const sentLine = shown().status;
  const r5 = await draft('1', 'Ship it after the release.', 'T');
  eq([/^Sent at /.test(sentLine), r5.outcome, shown().status, shown().failed, view.states.has(keyS)], [true, 'drafted', '', false, false],
    'once a suggestion is put in the box, the status line no longer says the last answer was sent');
  view.setState(keyS, { kind: 'notReceived', reason: 'nobody' });
  const failedLine = shown().status;
  const r6 = await draft('1', 'Ship it next week.', 'T');
  eq([/Copied to the clipboard/.test(failedLine), r6.outcome, shown().status, shown().failed], [true, 'drafted', '', false],
    'nor that it was not sent');
  const r7 = await draft('1', 'Ship it.', 'S');
  view.receive({ type: 'draft', key: view.current.key, text: 'My own.' });
  view.setState(view.current.key, { kind: 'notReceived', reason: 'nobody' });
  const r8 = await draft('1', 'Ship it now.', 'S');
  eq([r7.outcome, r8.outcome, /Copied to the clipboard/.test(shown().status)], ['drafted', 'kept', true],
    'a suggestion the box does not take, as the user wrote their own, leaves the status line as it was');

  /* The page: the hint stays while the box holds the suggestion as it came. */
  const page = runPage(view.html());
  page.post({ type: 'show', key: 'k', running: true, busy: false, conversation: 'Task', row: 'Row 1', question: 'Merge it?', note: '', detail: '',
    draft: 'Yes.', suggested: 'Yes.', suggestedBy: 'Suggested by supervisor "Lead".', notRunning: '', status: '', failed: false });
  const hintShown = page.els.suggested.textContent;
  page.els.text.value = 'Yes, after the tests.';
  page.fire(page.els.text, 'input');
  const hintAfterEdit = page.els.suggested.textContent;
  page.post({ type: 'suggest', key: 'k', text: 'No.', old: 'Yes.' });
  const kept = page.els.text.value;
  page.els.text.value = 'Yes.';
  page.post({ type: 'suggest', key: 'k', text: 'Yes, now.', old: 'Yes.' });
  eq([hintShown, hintAfterEdit, kept, page.els.text.value], ['Suggested by supervisor "Lead".', '', 'Yes, after the tests.', 'Yes, now.'],
    'the page names who suggested it only while the box holds the suggestion, and replaces the box only while it still holds the old text');
  page.post({ type: 'show', key: 'k', running: true, busy: false, conversation: 'Task', row: 'Row 1', question: 'Merge it?', note: '', detail: '',
    draft: 'Yes, now.', suggested: 'Yes, now.', suggestedBy: 'Suggested by supervisor "Lead".', notRunning: '', status: '', failed: false });
  page.fire(page.els.send, 'click');
  eq(page.sent.filter((m) => m.type === 'send').pop(), { type: 'send', key: 'k', text: 'Yes, now.' }, 'Send sends the text in the box as it is');
  b.dispose && b.dispose();
};
