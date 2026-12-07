// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What a waiting row waits for in the plan bar's hover lists (shared/page/plan-bar.js, `awaits` on the summary's `open`
 * rows): the words in English, Simplified and Traditional Chinese, the link and the callback a click on it calls, and a
 * list with a link that stays up while the pointer moves onto it.
 */
const path = require('path');
const { stand } = require('../page-stand');

module.exports = async ({ eq, root, wait }) => {
  const bar = require(path.join(root, 'shared', 'page', 'plan-bar.js'));
  const X = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
  const summary = { total: 4, done: 1, counts: { done: 1, doing: 0, waiting: 3, discussing: 0, todo: 0, parked: 0 }, asking: { waiting: 0, discussing: 0 },
    questions: 0, allDone: false, current: null, open: [
      { number: '2', title: 'Publish', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '1', title: 'Build it', state: 'done' } },
      { number: '3', title: 'Wait for review', state: 'waiting', depth: 1,
        awaits: { kind: 'session', sourceId: 'codex', sessionId: X, title: 'Review the parser', doing: 'Read the diff' } },
      { number: '4', title: 'Ghost', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '9', title: '', state: null } },
    ] };
  const rows = (m, k) => m.lists[k].rows.map((r) => [r.text, r.wait || '', r.link || null]);
  const en = bar.model(summary, 600, false, 'en');
  eq(rows(en, ''), [
    ['2 Publish', 'waiting for row 1 "Build it" (done)', { kind: 'row', row: '1' }],
    ['3 Wait for review', 'waiting for "Review the parser"', { kind: 'session', sourceId: 'codex', sessionId: X, title: 'Review the parser', doing: 'It is doing: Read the diff' }],
    ['4 Ghost', 'waiting for row 9 (no such row)', { kind: 'row', row: '9' }],
  ], 'each open row that names a target lists it after its title, with what a click opens');
  eq(rows(en, 'waiting').map((r) => r[1]), rows(en, '').map((r) => r[1]), 'and so does the waiting bubble\'s list');
  const zh = bar.model(summary, 600, false, 'zh-CN'), tw = bar.model(summary, 600, false, 'zh-TW');
  eq([rows(zh, '').map((r) => r[1]), zh.lists[''].rows[1].link.doing, rows(tw, '').map((r) => r[1])],
    [['在等第 1 行「Build it」（已完成）', '在等「Review the parser」', '在等第 9 行（没有这一行）'],
      '它在做：Read the diff',
      ['在等第 1 行「Build it」（已完成）', '在等「Review the parser」', '在等第 9 行（沒有這一行）']],
    'in Chinese the words are Chinese, Traditional for a Traditional page');
  eq([bar.waitOf({ kind: 'row', number: '3', title: 'T', state: 'dropped' }, 'zh').wait, bar.waitOf({ kind: 'session', sessionId: 'abc' }, 'en').wait,
    bar.waitOf(null), bar.waitOf({ kind: 'session' }), bar.waitOf({ kind: 'other', number: '1' })],
  ['在等第 3 行「T」（已放弃）', 'waiting for "abc"', null, null, null],
  'a dropped row says so, a conversation without a title goes by its id, and anything else names no target');

  /* ── In a page ── */
  const doc = stand();
  const calls = [];
  const b = bar.create(doc, { onOpen: (x) => calls.push(['open', x]), onConversation: (t) => calls.push(['conversation', t]),
    onSupervisor: (t) => calls.push(['supervisor', t]) });
  doc.body.appendChild(b.el);
  b.fit(600);
  b.update(summary);
  const list = () => doc.body.childNodes[1] || null;
  const links = () => (list() ? list().all((n) => n.className === 'apb-wait') : []);
  b.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  eq([links().map((n) => [n.textContent, n.getAttribute('role'), n.title]), list().style.pointerEvents],
    [[['waiting for row 1 "Build it" (done)', 'link', undefined], ['waiting for "Review the parser"', 'link', 'It is doing: Read the diff'],
      ['waiting for row 9 (no such row)', 'link', undefined]], 'auto'],
    'the hover list shows them as links, the conversation\'s with its doing row as its own hover, and the list takes the pointer');
  b.el.fire('mouseleave');
  list().fire('mouseenter');
  await wait(bar.LINGER_MS + 50);
  eq(!!list(), true, 'the list stays while the pointer moves from the bar onto it');
  links()[1].fire('click');
  eq([calls.splice(0), !!list()], [[['conversation', { sourceId: 'codex', sessionId: X, title: 'Review the parser' }]], false],
    'a click on a conversation calls onConversation with it, not onOpen, and the list closes');
  b.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  links()[0].fire('click');
  eq(calls.splice(0), [['open', { row: '1' }]], 'a click on a row calls onOpen with that row');
  b.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  list().fire('mouseleave');
  await wait(bar.LINGER_MS + 50);
  eq(!!list(), false, 'the list goes a moment after the pointer leaves it');
  b.el.fire('click');
  eq(calls.splice(0), [['open', undefined]], 'a click on the bar itself still calls onOpen with nothing');
  b.destroy();

  const d2 = stand(), old = [];
  const o = bar.create(d2, { onSupervisor: (t) => old.push(t) });
  d2.body.appendChild(o.el);
  o.fit(600);
  o.update(summary);
  o.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  const w2 = d2.body.childNodes[1].all((n) => n.className === 'apb-wait');
  w2[1].fire('click');
  eq([w2.map((n) => n.getAttribute('role')), old], [[null, 'link', null], [{ sourceId: 'codex', sessionId: X, title: 'Review the parser' }]],
    'a page with no onConversation gets the conversation through onSupervisor, and with no onOpen the rows are plain text');
  o.destroy();

  const d3 = stand();
  const q = bar.create(d3, {});
  d3.body.appendChild(q.el);
  q.fit(600);
  q.update(summary);
  q.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  const box = d3.body.childNodes[1];
  eq([box.all((n) => n.className === 'apb-wait').map((n) => n.getAttribute('role')), box.style.pointerEvents, box.getAttribute(bar.MARK + '-links')],
    [[null, null, null], undefined, null], 'without the callbacks the words are plain text and the list lets the pointer through, as before');
  q.el.fire('mouseleave');
  eq(d3.body.childNodes.length, 1, 'and goes as soon as the pointer leaves the bar');
  q.destroy();
};
