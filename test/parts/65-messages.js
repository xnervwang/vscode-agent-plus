// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations (src/messages.js, src/message-line.js): the first line put before a message, the
 * channel a message goes on, the count each pair keeps and when it starts again, and what a window does with each
 * request the shared Python writes, through the stand-in VS Code with the views and deliver() as an extension sees them.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const line = require(path.join(root, 'src', 'message-line.js'));
  const messages = require(path.join(root, 'src', 'messages.js'));
  const marks = require(path.join(root, 'src', 'title-marks.js'));
  const CHANNEL = 'claude-code-send-message';

  /* \u2500\u2500 The first line \u2500\u2500 */
  {
    eq(line.firstLine({ title: 'Release notes', sourceId: 'codex', sessionId: 'abc-1' }),
      'Message from "Release notes" (codex:abc-1), not from the user:', 'the first line names the sender\'s title and key');
    eq([line.cleanTitle('Fix "the" parser\nnow\u{1F451} \u{1F4E9}\uFE0F'), line.cleanTitle(' \u23F3 Temp\ttitle  '), line.cleanTitle('', 'ses_1'),
      line.cleanTitle('\u{1F451}', 'ses_2'), Array.from(line.cleanTitle('\u4E2D'.repeat(250))).length, line.cleanTitle(`${'x'.repeat(199)} y`)],
    ["Fix 'the' parser now", 'Temp title', 'ses_1', 'ses_2', 200, 'x'.repeat(199)],
    'the title loses its marks, line breaks and tabs become spaces, " becomes \', it is cut to 200 code points and trimmed, and an empty one gives the session id');
    eq(['Crowned \u{1F451}', '\u23F3 Temporary', 'Unread \u2709\uFE0E'].map((t) => line.cleanTitle(t)),
      ['Crowned \u{1F451}', '\u23F3 Temporary', 'Unread \u2709\uFE0E'].map((t) => marks.withoutMarks(t)), 'the marks taken out are the ones src/title-marks.js draws');
    eq([line.firstLine({ title: 't', sourceId: 'has space', sessionId: 'x' }), line.firstLine({ title: 't', sourceId: 'codex', sessionId: ' x' }),
      line.firstLine({ title: 't', sourceId: 'codex', sessionId: 'a\nb' }), line.firstLine({ title: 't', sourceId: 'codex', sessionId: 'y'.repeat(201) })],
    ['', '', '', ''], 'no first line for a source id or a session id it cannot carry');
    const made = line.compose({ title: 'A', sourceId: 'opencode-plus', sessionId: 'ses_X1', text: 'line one\nline two' });
    const got = line.messageFrom(made);
    eq([got && got.key, got && got.title, got && got.body, line.isMessage(made)], ['opencode-plus:ses_X1', 'A', 'line one\nline two', true],
      'a composed message is read back with its sender and its text');
    const notOnes = ['Message from "A" (codex:x), not from the user', 'Message from "A" (codex:x), not from the user: and more',
      'Message from me: hello', ' Message from "A" (codex:x), not from the user:', 'Message from "A "B" (codex:x), not from the user:',
      'Message from "A" (codex x), not from the user:', 'Message from "A" (:x), not from the user:', 'Message from "A" (codex:), not from the user:',
      `Message from "${'t'.repeat(201)}" (codex:x), not from the user:`, 'Message from "A" codex:x, not from the user:', ''];
    eq(notOnes.map((t) => line.isMessage(t)), notOnes.map(() => false),
      'only the whole line counts: a missing colon, more after it, another opening, a space before, a quote in the title, a bad key or a long title is not one');
    eq([line.isMessage('Message from "A" (codex:x), not from the user:\r\nbody'), line.parse('Message from "" (codex:x), not from the user:').title,
      line.messagesIn('hi\nMessage from "A" (codex:x), not from the user:\nok\nMessage from "B" (claude-code:y), not from the user:').map((m) => m.key)],
    [true, '', ['codex:x', 'claude-code:y']], 'a CR before the line end is let through, an empty title is read, and messagesIn finds every first line in a text');
  }

  /* \u2500\u2500 Which channel \u2500\u2500 */
  {
    const src = (id, messaging, more = {}) => Object.assign({ protocol: 1, id, label: id, features: ['messages'], messaging,
      canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) }, more);
    const native = (address) => ({ generic: true, channels: [{ id: CHANNEL, send: true, receive: true, reach: 'machine' }],
      addressOf: (c, id) => (c === CHANNEL ? address(id) : ''), instructionFor: (c, a) => `Send it with SendMessage to "${a}".` });
    const p = (source, sessionId) => ({ sourceId: source ? source.id : 'gone', sessionId, source, label: source ? source.label : 'Gone' });
    const cc = src('claude-code', native((id) => (id === 'off' ? '' : `name-${id}`)));
    eq(messages.route(p(cc, 'a'), p(cc, 'b')), { channel: CHANNEL, address: 'name-b', instruction: 'Send it with SendMessage to "name-b".' },
      'two conversations of one agent with a native channel use it, addressed as the receiver gives it, in the sender\'s words');
    eq(messages.route(p(cc, 'a'), p(cc, 'off')), { channel: 'agent-plus' }, 'a receiver with no address there now falls back to Agent Plus\'s channel');
    const codex = src('codex', { generic: true, channels: [] });
    eq([messages.route(p(cc, 'a'), p(codex, 'c')), messages.route(p(codex, 'c'), p(cc, 'a'))], [{ channel: 'agent-plus' }, { channel: 'agent-plus' }],
      'agents with no channel in common use Agent Plus\'s, both ways');
    const remote = src('claude-code', { generic: false, channels: [{ id: 'far', send: true, receive: true, reach: 'remote' }], addressOf: () => 'x', instructionFor: () => 'y' });
    eq(messages.route(p(remote, 'a'), p(remote, 'b')).channel, '', 'a channel that reaches other machines is not chosen in this version');
    const order = src('x', { generic: true, channels: [{ id: 'one', send: true, receive: true, reach: 'machine' }, { id: 'two', send: true, receive: true, reach: 'machine' }],
      addressOf: (c) => (c === 'one' ? '' : 'there'), instructionFor: (c, a) => `${c} to ${a}` });
    eq(messages.route(p(order, 'a'), p(order, 'b')), { channel: 'two', address: 'there', instruction: 'two to there' },
      'channels are tried in the sender\'s order, skipping one the receiver gives no address on');
    const sendOnly = src('x', { generic: false, channels: [{ id: 'one', send: true, receive: false, reach: 'machine' }], addressOf: () => 'a', instructionFor: () => 'i' });
    const noWords = src('x', { generic: false, channels: [{ id: 'one', send: true, receive: true, reach: 'machine' }], addressOf: () => 'a', instructionFor: () => '' });
    eq([messages.route(p(sendOnly, 'a'), p(sendOnly, 'b')).channel, messages.route(p(noWords, 'a'), p(noWords, 'b')).channel], ['', ''],
      'not where the receiver does not receive, nor where the sender cannot say how to send');
    const quiet = src('quiet', { generic: false, channels: [] });
    const r1 = messages.route(p(quiet, 'a'), p(codex, 'c'));
    eq([r1.channel, /has not given its model the command/.test(r1.reason)], ['', true], 'a sender without the shared command and no channel in common cannot send, and is told why');
    const old = { protocol: 1, id: 'old', label: 'Old Plus', canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) };
    const r2 = messages.route(p(codex, 'c'), p(old, 'o'));
    eq([r2.channel, /Old Plus's extension does not take messages/.test(r2.reason)], ['', true],
      'a receiver whose extension does not list \'messages\' gets nothing, even though it can be typed into');
    eq(messages.route(p(codex, 'c'), p(null, 'z')), { channel: 'agent-plus' }, 'a receiver whose extension is not registered in this window goes on Agent Plus\'s channel');
    const r3 = messages.route(p(old, 'o'), p(codex, 'c'));
    eq([r3.channel, /does not send messages/.test(r3.reason)], ['', true], 'a sender whose extension does not list \'messages\' cannot send');
    const throwing = src('t', { get generic() { throw new Error('no'); }, get channels() { throw new Error('no'); },
      addressOf() { throw new Error('no'); }, instructionFor() { throw new Error('no'); } });
    const badGetter = Object.defineProperty(src('b', null), 'messaging', { get() { throw new Error('no'); } });
    eq([messages.messagingOf(throwing), messages.messagingOf(badGetter), messages.route(p(badGetter, 'a'), p(codex, 'c')).channel],
      [{ generic: false, channels: [], addressOf: messages.messagingOf(throwing).addressOf, instructionFor: messages.messagingOf(throwing).instructionFor }, null, ''],
      'a part of messaging that throws when read or called counts as absent');
    eq([messages.messagingOf(throwing).addressOf(CHANNEL, 'x'), messages.messagingOf(src('w', { channels: [{ id: 'agent-plus', send: true, receive: true, reach: 'machine' },
      { id: 'k', send: true, receive: true, reach: 'nowhere' }, { id: 'k', send: true, receive: true, reach: 'machine' }, { id: 'k', send: false, receive: true, reach: 'machine' }] })).channels],
    ['', [{ id: 'k', send: true, receive: true, reach: 'machine' }]], 'channels named agent-plus, with an unknown reach, or given twice are left out');
  }

  /* \u2500\u2500 The count of each pair \u2500\u2500 */
  {
    const home = tmp('pairs-home');
    const n = [];
    for (let i = 0; i < 6; i++) n.push(await messages.countMessage(home, 'codex:a', 'claude-code:b', 100, 1000 + i));
    eq(n.map((x) => [x.counted, x.n]), [[true, 1], [true, 2], [true, 3], [true, 4], [true, 5], [false, 5]],
      `five messages in a row are counted and the sixth is not, the default limit being ${messages.DEFAULT_MAX}`);
    eq((await messages.countMessage(home, 'claude-code:b', 'codex:a', 100, 2000)).counted, false, 'the pair is the same in either order');
    const after = await messages.countMessage(home, 'codex:a', 'claude-code:b', 150, 3000);
    eq([after.counted, after.n], [true, 1], 'a user message in either conversation later than the last one counted starts the count again');
    eq([await messages.giveBack(home, 'claude-code:b', 'codex:a'), messages.readPairs(home).pairs.map((x) => x.n)], [true, [0]],
      'a message that did not get there gives its count back');
    await messages.writeMax(home, 2);
    eq([messages.readPairs(home).max, (await messages.countMessage(home, 'codex:a', 'codex:c', 0, 4000)).max], [2, 2], 'the limit is written to the file and used from it');
    const lockDir = path.join(home, messages.DIR, `${messages.PAIRS}.lock`);
    fs.mkdirSync(lockDir);
    const stale = new Date(Date.now() - 60000);
    fs.utimesSync(lockDir, stale, stale);
    eq([(await messages.countMessage(home, 'codex:a', 'codex:d', 0, 5000)).counted, fs.existsSync(lockDir)], [true, false], 'a lock a dead process left is cleared');
    eq(messages.limitReason(5, 5, 'Other'), 'this conversation and "Other" have sent each other 5 messages in a row since the user last wrote in either of them. '
      + 'Once the user writes in either conversation, messages can go again. The limit is the agentPlus.messages.maxInARow setting, now 5', 'the refusal names the count, how it starts again, and the setting');
  }

  /* \u2500\u2500 Requests, through a window \u2500\u2500 */
  const viewOptions = { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, messagePollMs: 30, messageClaimLaterMs: 300, messageVerifyMs: 300,
    attentionMs: 50 };
  const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (!(v = fn()) && Date.now() < end) await wait(20); return v; };
  /* Read once and removed, as messaging.py reads an answer. */
  const answerOf = (home, key) => {
    const f = path.join(home, messages.DIR, `${key}.result.json`);
    let got = null;
    try { got = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; }
    try { fs.unlinkSync(f); } catch (_) { /* read once is enough */ }
    return got;
  };
  const ask = async (b, request, ms) => {
    const key = messages.writeRequest(b.home, request);
    return until(() => answerOf(b.home, key), ms);
  };
  const made = [];
  const typed = [];
  const conv = (sessionId, title, more = {}) => Object.assign({ sessionId, title, state: 'idle', activity: 'stopped', running: true, lastActiveAt: Date.now(), cwd: '/' }, more);
  const sourceA = (over = {}) => Object.assign({ protocol: 1, id: 'codex', label: 'Codex', features: ['messages'],
    messaging: { generic: true, channels: [] },
    madeRequest: async (id, kind, text, extra) => { made.push([id, kind, text, extra && extra.to]); return id !== 'liar'; },
    isFocused: (id) => id === 'ses-a' || id === 'liar',
    listConversations: async () => [conv('ses-a', 'Sender \u{1F4E9}', { lastUserAt: 1000 }), conv('liar', 'Liar'), conv('slow', 'Slow')],
    canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) }, over);
  let answer = { outcome: 'submitted' };
  const sourceB = { protocol: 1, id: 'opencode-plus', label: 'OpenCode Agent Plus', features: ['messages'], messaging: { generic: true, channels: [] },
    listConversations: async () => [conv('ses_B1', 'Receiver "B"', { lastUserAt: 500 })],
    canDeliver: (id) => id === 'ses_B1', deliverAnswer: async (id, text) => { typed.push([id, text]); return answer; } };
  const sourceOld = { protocol: 1, id: 'old', label: 'Old Plus', listConversations: async () => [conv('o1', 'Old one')],
    canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) };
  const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.messages.maxInARow': 2 } });
  b.api.registerSource(sourceA());
  b.api.registerSource(sourceB);
  b.api.registerSource(sourceOld);
  await wait(150);
  const send = (from, to, text = 'Please run the tests.') => ask(b, { kind: 'send', from: { sourceId: 'codex', sessionId: from }, to, text });

  const r1 = await send('ses-a', 'opencode-plus:ses_B1');
  eq([r1 && r1.outcome, r1 && r1.count, r1 && r1.max, r1 && r1.title, typed[0]],
    ['submitted', 1, 2, "Receiver 'B'", ['ses_B1', 'Message from "Sender" (codex:ses-a), not from the user:\nPlease run the tests.']],
    'a message goes to the conversation through deliver(), its first line naming the sender, and the answer gives the outcome and the count against the limit');
  eq([made[0], fs.readdirSync(path.join(b.home, messages.DIR)).filter((n) => !n.startsWith(messages.PAIRS))], [['ses-a', 'send', 'Please run the tests.', 'opencode-plus:ses_B1'], []],
    'the sender\'s extension was asked whether the conversation made the request, with its text and target, and the folder is left with the count alone');
  const r2 = await send('ses-a', 'opencode-plus:ses_B1', 'Second.');
  const r3 = await send('ses-a', 'opencode-plus:ses_B1', 'Third.');
  eq([r2 && r2.outcome, r3 && r3.outcome, r3 && /have sent each other 2 messages in a row/.test(r3.reason), r3 && /maxInARow setting, now 2/.test(r3.reason), typed.length],
    ['submitted', 'refused', true, true, 2], 'with the setting at 2, the third message in a row is refused with the count and the setting, and not typed');
  sourceB.listConversations = async () => [conv('ses_B1', 'Receiver "B"', { lastUserAt: Date.now() })];
  await b.control.state.handlers['agentPlus.refreshWorkPlan']();
  await wait(150);
  const r4 = await send('ses-a', 'opencode-plus:ses_B1', 'After the user wrote.');
  eq([r4 && r4.outcome, r4 && r4.count], ['submitted', 1], 'once the user writes in either conversation, the count starts again');
  answer = { outcome: 'notReceived', reason: 'it is waiting for approval of bash in its window' };
  const r5 = await send('ses-a', 'opencode-plus:ses_B1', 'Not taken.');
  eq([r5 && r5.outcome, r5 && r5.reason, r5 && r5.count, messages.readPairs(b.home).pairs.find((p) => p.a === 'codex:ses-a').n],
    ['notReceived', 'it is waiting for approval of bash in its window', 1, 1], 'a message the receiver did not take gives its reason, and its count back');
  answer = { outcome: 'drafted' };
  eq((await send('ses-a', 'opencode-plus:ses_B1', 'Drafted.')).outcome, 'drafted', 'the receiver\'s drafted comes back as it is');

  const liar = await send('liar', 'opencode-plus:ses_B1');
  eq([liar && liar.outcome, liar && /found no record that this conversation asked/.test(liar.reason)], ['refused', true],
    'a request the sender\'s extension does not confirm is refused');
  const refusals = await Promise.all([
    send('ses-a', 'opencode-plus:ses_B1', '   '),
    send('ses-a', 'nonsense'),
    send('ses-a', 'codex:ses-a'),
    send('ses-a', 'opencode-plus:ses_B1', 'x'.repeat(messages.MAX_TEXT + 1)),
    send('ses-a', 'old:o1'),
  ]);
  eq(refusals.map((r) => r && r.outcome), ['refused', 'refused', 'refused', 'refused', 'refused'],
    'an empty message, a target that is not a key, a message to itself, one too long, and one to an extension that does not take messages are refused');
  eq(/Old Plus's extension does not take messages/.test(refusals[4] && refusals[4].reason), true, 'and the last says which extension');

  /* The sender's extension is slow to confirm. */
  const slow = Object.assign(sourceA({ id: 'slowsrc', label: 'Slow', madeRequest: () => new Promise(() => {}), isFocused: () => true }));
  b.api.registerSource(slow);
  await wait(100);
  const late = await ask(b, { kind: 'send', from: { sourceId: 'slowsrc', sessionId: 's1' }, to: 'opencode-plus:ses_B1', text: 'x' });
  eq([late && late.outcome, late && /found no record/.test(late.reason)], ['refused', true], 'a confirmation that does not come within its time is a refusal');
  const noCheck = Object.assign(sourceA({ id: 'nocheck', label: 'No Check', madeRequest: undefined, isFocused: () => true }));
  b.api.registerSource(noCheck);
  await wait(100);
  const unchecked = await ask(b, { kind: 'send', from: { sourceId: 'nocheck', sessionId: 'n1' }, to: 'opencode-plus:ses_B1', text: 'x' });
  eq([unchecked && unchecked.outcome, unchecked && /cannot confirm that this conversation asked/.test(unchecked.reason)], ['refused', true],
    'an extension that gives no madeRequest cannot send');

  /* Native channel between two conversations of one agent. */
  const cc = { protocol: 1, id: 'claude-code', label: 'Claude Code', features: ['messages'], isFocused: () => true,
    messaging: { generic: true, channels: [{ id: CHANNEL, send: true, receive: true, reach: 'machine' }], addressOf: (c, id) => `name-${id}`,
      instructionFor: (c, a) => `Send it with SendMessage to "${a}".` },
    madeRequest: async () => true, listConversations: async () => [conv('c1', 'One'), conv('c2', 'Two')], canDeliver: () => true, deliverAnswer: async () => ({ outcome: 'submitted' }) };
  b.api.registerSource(cc);
  await wait(150);
  const nat = await ask(b, { kind: 'send', from: { sourceId: 'claude-code', sessionId: 'c1' }, to: 'claude-code:c2', text: 'hi' });
  eq([nat && nat.outcome, nat && nat.channel, nat && nat.instruction], ['native', CHANNEL, 'Send it with SendMessage to "name-c2".'],
    'a message that has a native channel is not sent here: the answer gives the channel and how to send on it');

  /* The list. */
  const list = await ask(b, { kind: 'list', from: { sourceId: 'claude-code', sessionId: 'c1' } });
  const byKey = new Map(((list && list.conversations) || []).map((c) => [c.key, c]));
  eq([list && list.outcome, byKey.has('claude-code:c1'), byKey.get('claude-code:c2') && byKey.get('claude-code:c2').channel,
    byKey.get('claude-code:c2') && byKey.get('claude-code:c2').instruction, byKey.get('opencode-plus:ses_B1') && byKey.get('opencode-plus:ses_B1').channel,
    byKey.get('opencode-plus:ses_B1') && byKey.get('opencode-plus:ses_B1').agent, byKey.get('codex:ses-a') && byKey.get('codex:ses-a').open,
    byKey.get('old:o1') && byKey.get('old:o1').channel, list && list.max],
  ['listed', false, CHANNEL, 'Send it with SendMessage to "name-c2".', 'agent-plus', 'OpenCode Agent Plus', true, '', 2],
  'the list leaves out the sender and says for each conversation which agent it is, whether a window shows it, and how a message would go');

  /* Who takes a request. */
  {
    const key = messages.writeRequest(b.home, { kind: 'send', from: { sourceId: 'unknown', sessionId: 'u1' }, to: 'codex:ses-a', text: 'x' });
    await wait(600);
    eq([answerOf(b.home, key), fs.existsSync(path.join(b.home, messages.DIR, `${key}.json`))], [null, true],
      'a request from an agent whose extension is not registered here is left for a window that has it');
    const away = sourceA({ id: 'away', label: 'Away', isFocused: () => false, listConversations: async () => [conv('w1', 'Away one')] });
    b.api.registerSource(away);
    await wait(100);
    const start = Date.now();
    const k2 = messages.writeRequest(b.home, { kind: 'list', from: { sourceId: 'away', sessionId: 'w1' } });
    const got = await until(() => answerOf(b.home, k2));
    eq([got && got.outcome, Date.now() - start >= viewOptions.messageClaimLaterMs], ['listed', true],
      'a window that does not show the sender takes the request only after the wait it leaves the one that does');
    const old = messages.writeRequest(b.home, { kind: 'list', from: { sourceId: 'codex', sessionId: 'ses-a' } }, Date.now() - messages.LATE_MS - 1000);
    await wait(300);
    eq([answerOf(b.home, old), fs.readdirSync(path.join(b.home, messages.DIR)).filter((n) => n.startsWith(old))], [null, []],
      'a request given up on long ago is removed without an answer');
  }
  b.close();

  /* Restricted Mode: nothing is taken. */
  {
    const r = boot(root, tmp, { viewOptions, trusted: false });
    r.api.registerSource(sourceA());
    await wait(150);
    const key = messages.writeRequest(r.home, { kind: 'list', from: { sourceId: 'codex', sessionId: 'ses-a' } });
    await wait(500);
    eq(answerOf(r.home, key), null, 'in Restricted Mode a window takes no request');
    r.close();
  }

  /* A window whose source does not list 'messages' turns down a message deliver() hands it, saying why. */
  {
    const answers = require(path.join(root, 'src', 'answers.js'));
    const got = [];
    const old = { protocol: 1, id: 'old', label: 'Old Plus', canDeliver: () => true, deliverAnswer: async (id, text) => { got.push(text); return { outcome: 'submitted' }; } };
    const via = answers.throughSources((id) => (id === 'old' ? old : null));
    let report = null;
    via.hand({ sourceId: 'old', sessionId: 'o1', text: 'x', id: 'k', message: true }, (r) => { report = r; });
    await until(() => report);
    let plain = null;
    via.hand({ sourceId: 'old', sessionId: 'o1', text: 'y', id: 'k2' }, (r) => { plain = r; });
    await until(() => plain);
    eq([report && report.outcome, report && /Old Plus in the window that has it open does not take messages/.test(report.reason), plain && plain.outcome, got],
      ['notReceived', true, 'submitted', ['y']], 'a record marked as a message is not typed into a source that does not list \'messages\'; any other record is');
  }
};
