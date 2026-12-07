// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * shared/page/plan-bar.js, the plan bar Claude Code Plus and Codex Plus draw above their agent's input box, run under
 * Node, where it is also a module, against a stand-in document.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fake = require('../fake-vscode');

/* Just enough of a document for the bar: elements with children, attributes, text, style and events that bubble. */
function stand() {
  class Node {
    constructor(tag, doc) { this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc; this.childNodes = []; this.parentNode = null;
      this.attrs = {}; this.style = { cssText: '', display: '' }; this.className = ''; this.listeners = {}; this._text = ''; this.innerHTML = ''; }
    get firstChild() { return this.childNodes[0] || null; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    set textContent(v) { this.childNodes = []; this._text = String(v); }
    get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join(''); }
    addEventListener(k, fn) { (this.listeners[k] = this.listeners[k] || []).push(fn); }
    getBoundingClientRect() { return { left: 20, top: 500, bottom: 526, width: 600, height: 26 }; }
    fire(type, extra = {}) {
      const ev = Object.assign({ type, target: this, stopped: false, prevented: false, stopPropagation() { this.stopped = true; },
        preventDefault() { this.prevented = true; } }, extra);
      for (let n = this; n && !ev.stopped; n = n.parentNode) for (const fn of n.listeners[type] || []) fn(ev);
      return ev;
    }
    all(test, out = []) { for (const c of this.childNodes) { if (test(c)) out.push(c); c.all(test, out); } return out; }
    find(cls) { return this.all((c) => (' ' + c.className + ' ').includes(' ' + cls + ' '))[0] || null; }
  }
  const doc = { createElement: (t) => new Node(t, doc), defaultView: { innerWidth: 1000, innerHeight: 800 } };
  doc.head = new Node('head', doc);
  doc.body = new Node('body', doc);
  return doc;
}

module.exports = async ({ eq, root, wait }) => {
  const file = path.join(root, 'shared', 'page', 'plan-bar.js');
  const text = fs.readFileSync(file, 'utf8');
  eq([/[^\x00-\x7f]/.test(text), /=>|`|\b(let|const|class)\b/.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))], [false, false],
    'the plan bar is ASCII and ES5, as the page scripts it goes into are');
  const bar = require(file);
  {
    const page = vm.createContext({ setTimeout, clearTimeout });
    page.globalThis = page;
    vm.runInContext(text, page);
    eq([typeof page.agentPlusPlanBar.create, page.agentPlusPlanBar.COMPACT_BELOW], ['function', bar.COMPACT_BELOW],
      'in a page it is one global object, agentPlusPlanBar, with the width below which both extensions draw it compact');
  }

  const rowsOf = (spec) => spec.map(([number, title, state, depth, asks]) => Object.assign({ number, title, state, depth }, asks ? { asks: true } : {}));
  const busy = { total: 14, done: 4, counts: { done: 4, doing: 2, waiting: 3, discussing: 3, todo: 2, parked: 0 }, asking: { waiting: 1, discussing: 2 },
    questions: 3, allDone: false, current: { number: '3.2', title: 'CLI: budget subcommand', state: 'doing', dim: false },
    open: rowsOf([['3', 'CLI', 'doing', 1], ['3.2', 'CLI: budget subcommand', 'doing', 2], ['4', 'Refunds', 'waiting', 1, true], ['5', 'Report', 'waiting', 1],
      ['6', 'Fonts', 'waiting', 1], ['7', 'Month', 'discussing', 1, true], ['8', 'Names', 'discussing', 1, true], ['9', 'Colours', 'discussing', 1],
      ['10', 'Docs', 'todo', 1], ['11', 'Tests', 'todo', 1]]),
    asks: [{ number: '4', title: 'Refunds', question: 'Skip negative amounts?' }, { number: '7', title: 'Month', question: 'This month or last?' },
      { number: '8', title: 'Names', question: '' }] };
  const parked = { total: 10, done: 9, counts: { done: 9, parked: 1 }, asking: {}, questions: 0, allDone: false, current: null,
    open: rowsOf([['10', 'Handle refunds later', 'parked', 1]]), asks: [] };
  const finished = { total: 12, done: 12, counts: { done: 12 }, asking: {}, questions: 0, allDone: true, current: null, open: [], asks: [] };
  const older = { total: 6, done: 1, counts: { done: 1, doing: 1, waiting: 2, todo: 2 }, questions: 1, allDone: false, current: null, open: [] };
  const wide = bar.COMPACT_BELOW + 200, narrow = bar.COMPACT_BELOW - 1;
  const look = (m) => m && [m.compact, m.bubbles.map((b) => b.state + ':' + b.n).join(' '), m.done, m.questions, m.label];
  eq([look(bar.model(busy, wide)), look(bar.model(parked, wide)), look(bar.model(finished, wide)), look(bar.model(older, wide))], [
    [false, 'doing:2 waiting:2 discussing:1 todo:2', false, '3 to decide', 'Work plan: 2 doing, 2 waiting, 1 discussing, 2 to do; 3 questions wait for your answer'],
    [false, '', false, '', 'Work plan: 1 row open'],
    [false, '', true, '', 'Work plan: all rows done'],
    [false, 'doing:1 waiting:2 todo:2', false, '1 to decide', 'Work plan: 1 doing, 2 waiting, 2 to do; 1 question waits for your answer'],
  ], 'four summaries: a busy plan gets a bubble for each of doing, waiting, discussing and todo in that order, its rows waiting for the answer counted in "to decide" only; a parked one gets none; a finished one is all done; an older one without `asking` counts its asking rows in their states');
  {
    const m = bar.model(busy, wide);
    eq(m.bubbles.reduce((sum, b) => sum + b.n, 0) + busy.questions + busy.counts.parked, busy.total - busy.done,
      'the bubbles and "to decide" add up, with the parked rows, to the rows still open');
  }
  eq([bar.BUBBLES, bar.WORD.todo], [['doing', 'waiting', 'discussing', 'todo'], 'to do'], 'which states get a bubble, and in what order, is set in one place');
  eq([look(bar.model(busy, narrow)).slice(0, 4), look(bar.model(busy, bar.COMPACT_BELOW))[0], look(bar.model(busy, 0))[0]],
    [[true, 'doing:2 waiting:2 discussing:1 todo:2', false, '3'], false, false],
    'below the threshold the bar is compact and "to decide" keeps only its number; at the threshold, or before the width is known, it is full');
  eq([bar.model(busy, bar.COMPACT_BELOW + bar.HYSTERESIS - 1, true).compact, bar.model(busy, bar.COMPACT_BELOW + bar.HYSTERESIS, true).compact,
    bar.model(busy, bar.COMPACT_BELOW + 1, false).compact, bar.HYSTERESIS > 0],
  [true, false, false, true], 'a compact bar is drawn full again only once it is HYSTERESIS pixels past the threshold, so a width near it does not flip the form');
  eq([bar.model(null, wide), bar.model({ total: 0 }, wide), bar.model('x', wide), look(bar.model({ total: 0, done: 0, counts: {}, allDone: true }, wide))],
    [null, null, null, [false, '', true, '', 'Work plan: all rows done']],
    'no summary, or one with nothing counted and something not done, draws no bar; one with every row archived or dropped is all done');
  {
    const l = bar.model(busy, wide).lists;
    eq([Object.keys(l).sort(), l[''].now, l[''].head, l[''].rows.length, l[''].rows[1], l[''].more],
      [['', 'ask', 'discussing', 'doing', 'todo', 'waiting'], '3.2 CLI: budget subcommand', '10 rows not done', 10, { state: 'doing', text: '3.2 CLI: budget subcommand', depth: 2 }, 0],
      'hovering the rest of the bar lists the open rows, under the current row\'s whole title and how many are not done');
    eq(l[''].rows.filter((r) => r.state === 'question').map((r) => r.text), ['4 Refunds', '7 Month', '8 Names'],
      'and a row waiting for the user\'s answer there has the question mark, as in the work plan view');
    eq([l.waiting, l.discussing.rows.map((r) => r.text)],
      [{ now: '', head: '2 waiting', rows: [{ state: 'waiting', text: '5 Report', depth: 1 }, { state: 'waiting', text: '6 Fonts', depth: 1 }], more: 0 }, ['9 Colours']],
      'hovering a bubble lists the rows of its state, without the ones that wait for the answer');
    eq([l.ask.head, l.ask.rows.map((r) => r.state + ' ' + r.text), l.ask.more], ['3 questions for you', ['question 4 Skip negative amounts?', 'question 7 This month or last?', 'question 8 Names'], 0],
      'hovering "to decide" lists the questions, using the row\'s title for a row that has none');
    eq([bar.model(finished, wide).lists, Object.keys(bar.model(parked, wide).lists)], [{}, ['']], 'a plan with none open has no list; parked rows are in the bar\'s list only');
  }
  {
    const many = Object.assign({}, busy, { total: 140, done: 4, counts: { todo: 136, done: 4 }, asking: {}, questions: 0,
      open: Array.from({ length: 30 }, (_, i) => ({ number: String(i + 1), title: 'Row ' + (i + 1), state: 'todo', depth: 1 })) });
    const l = bar.model(many, wide).lists;
    eq([l[''].rows.length, bar.MAX_LIST, l[''].more, l.todo.rows.length, l.todo.more], [30, 30, 106, 30, 106], 'a list ends at 30 rows and says how many more there are');
  }
  eq(Object.keys(bar.COLOR).map((k) => k + ' ' + bar.COLOR[k].replace(/^var\(--vscode-([\w-]+).*$/, '$1')), [
    'done charts-green', 'doing charts-blue', 'waiting descriptionForeground', 'discussing charts-yellow', 'todo charts-purple', 'parked disabledForeground'],
  'the states use the theme colours of the work plan view\'s state icons: amber for discussing, a neutral grey for waiting and a fainter one for parked');
  {
    const { vscode } = fake.create({});
    const undo = fake.install(vscode);
    fake.fresh(root);
    const look = require(path.join(root, 'src', 'workplan-view.js')).LOOK;
    undo();
    const theirs = Object.keys(bar.COLOR).map((k) => look[k].color.replace('.', '-'));
    eq(theirs, Object.keys(bar.COLOR).map((k) => bar.COLOR[k].replace(/^var\(--vscode-([\w-]+).*$/, '$1')), 'the same as LOOK in src/workplan-view.js says');
  }
  {
    const view = fs.readFileSync(path.join(root, 'src', 'workplan-view.js'), 'utf8');
    const asked = (/ThemeIcon\('question', new vscode\.ThemeColor\('([\w.]+)'\)\)/.exec(view) || [])[1] || '';
    eq([bar.ASK.replace(/^var\(--vscode-([\w-]+).*$/, '$1'), asked.replace('.', '-')], [bar.COLOR.discussing.replace(/^var\(--vscode-([\w-]+).*$/, '$1'), 'charts-yellow'],
      '"to decide" has the colour of the work plan view\'s question mark, which discussing uses too');
    eq(new Set(Object.values(bar.COLOR)).size, Object.keys(bar.COLOR).length, 'no two states of the bar share a colour');
  }
  {
    const css = (text.match(/var CSS = ([\s\S]*?);\n/) || [])[1] || '';
    eq([/\]\{display:flex[^}]*height:26px[^}]*overflow:hidden[^}]*white-space:nowrap[^}]*--apb-tint:' \+ TINT\.dark \+ '%;--apb-quiet:' \+ TINT\.dark \/ 2 \+ '%/.test(css),
      /body\.vscode-light \[' \+ MARK \+ '\],body\.vscode-high-contrast-light \[' \+ MARK \+ '\]\{--apb-tint:' \+ TINT\.light \+ '%;--apb-quiet:' \+ TINT\.light \/ 2 \+ '%;'\s*\+ '--apb-sup:' \+ SUP_FILL\.light \+ '\}/.test(css), bar.TINT.light > bar.TINT.dark,
      /\.apb-q\{' \+ pill \+ '[^}]*color:' \+ ASK_TEXT \+ ';background:' \+ ASK \+ '\}/.test(css), /'body\.vscode-high-contrast-light \.apb-q\{color:#fff\}'/.test(css),
      /body\.vscode-high-contrast \.apb-q/.test(css)],
    [true, true, true, true, true, false],
    'one line of one height; bubbles tinted more in light themes; "to decide" a solid fill with dark text, white text only in the light high contrast theme');
    eq([bar.DEEP, /body\.vscode-light \[' \+ MARK \+ '\],body\.vscode-light \[' \+ MARK \+ '-list\],body\.vscode-high-contrast-light \[' \+ MARK \+ '\],'\s*\+ 'body\.vscode-high-contrast-light \[' \+ MARK \+ '-list\]\{--apb-deep-doing:' \+ DEEP\.doing \+ '%;--apb-deep-discussing:' \+ DEEP\.discussing \+ '%\}'/.test(css),
      /'body\.vscode-high-contrast \[' \+ MARK \+ '\] \.apb-b,body\.vscode-high-contrast-light \[' \+ MARK \+ '\] \.apb-b,'\s*\+ 'body\.vscode-high-contrast \[' \+ MARK \+ '\] \.apb-sup,body\.vscode-high-contrast-light \[' \+ MARK \+ '\] \.apb-sup\{border:var\(--apb-edge\) solid var\(--vscode-contrastBorder, transparent\)\}'/.test(css)],
    [{ doing: 25, discussing: 30 }, true, true],
    'light themes darken two of the icons, and high contrast themes outline the bubbles and the supervisor label');
    eq([/'body\.vscode-high-contrast \[' \+ MARK \+ '\],body\.vscode-high-contrast-light \[' \+ MARK \+ '\]\{--apb-edge:1px\}'/.test(css),
      /--apb-sup:' \+ SUP_FILL\.dark \+ ';--apb-edge:0px\}'/.test(css),
      /'\.apb-b\{' \+ pill \+ 'padding:0 calc\(7px - var\(--apb-edge\)\) 0 calc\(5px - var\(--apb-edge\)\)\}'/.test(css)],
    [true, true, true],
    'that outline is 1 pixel in a high contrast theme and none elsewhere, and comes out of the bubbles\' padding, so it takes no width from the label\'s title');
    eq([bar.SUP_FILL, /--apb-quiet:' \+ TINT\.dark \/ 2 \+ '%;--apb-sup:' \+ SUP_FILL\.dark \+ ';/.test(css),
      /'\.apb-sup\{' \+ pill \+ 'flex:0 1 auto;min-width:0;overflow:hidden;padding:0 calc\(8px - var\(--apb-edge\)\) 0 calc\(5px - var\(--apb-edge\)\);background:var\(--apb-sup\)\}'/.test(css),
      /'\.apb-q\{' \+ pill \+ 'padding:0 8px 0 5px;/.test(css), /\.apb-sup\{[^}]*color:/.test(css)],
    [{ dark: 'rgba(128,128,128,.18)', light: 'rgba(0,0,0,.06)' }, true, true, true, false],
    'the supervisor label has the height, corners and padding of "to decide", its outline too coming out of the padding');
    eq([/'\.apb-sup\[data-fit=words\] \.apb-sup-dim,\.apb-sup\[data-fit=icon\] \.apb-sup-dim,\.apb-sup\[data-fit=icon\] \.apb-text\{display:none\}'/.test(css),
      /'\.apb-sup\[data-fit=icon\]\{padding:0 calc\(5px - var\(--apb-edge\)\)\}'/.test(css), /'\.apb-sup\[data-fit=none\]\{display:none\}'/.test(css)],
    [true, true, true], 'data-fit hides "not open", then the words, leaving the compass evenly padded, then the whole label');
  }
  eq(['zh-TW', 'zh-tw', 'zh-HK', 'zh-mo', 'zh-Hant', 'zh-Hant-TW', 'zh_TW', 'zh', 'zh-cn', 'zh-CN', 'zh-Hans', 'zh-sg', 'chinese', 'en', 'ja', '', undefined].map((l) => bar.langOf(l)),
    ['zh-tw', 'zh-tw', 'zh-tw', 'zh-tw', 'zh-tw', 'zh-tw', 'zh-tw', 'zh', 'zh', 'zh', 'zh', 'zh', 'zh', 'en', 'en', 'en', 'en'],
    'a page\'s language for Taiwan, Hong Kong, Macau or zh-Hant gets Traditional Chinese, any other Chinese gets Simplified Chinese, and the rest get English');
  eq([bar.model(busy, wide, false, 'zh-cn').questions, bar.model(busy, wide, false, 'zh-TW').questions, bar.model(busy, wide, false, 'en').questions,
    bar.model(busy, narrow, false, 'zh-cn').questions, bar.model(busy, wide, false, 'zh-cn').label],
  ['3 \u5f85\u4f60\u5b9a', '3 \u5f85\u4f60\u5b9a', '3 to decide', '3', 'Work plan: 2 doing, 2 waiting, 1 discussing, 2 to do; 3 questions wait for your answer'],
  '"to decide" is \u5f85\u4f60\u5b9a in either Chinese, and a compact bar keeps only the number');

  const doc = stand();
  const clicks = [];
  const b = bar.create(doc, { onOpen: () => clicks.push('open'), onAnswer: () => clicks.push('answer'), css: 'margin:0 0 8px' });
  doc.body.appendChild(b.el);
  eq([b.el.style.display, doc.head.childNodes.length, b.el.getAttribute('role'), b.el.style.cssText], ['none', 1, 'button', 'margin:0 0 8px'],
    'a new bar is hidden until it has a summary; its style goes into the head once');
  bar.create(doc, {});
  eq(doc.head.childNodes.length, 1, 'a second bar in the same document adds no second style');
  b.fit(wide);
  b.update(busy);
  const bubbles = () => b.el.all((c) => c.className === 'apb-b');
  eq([b.el.style.display, !!b.el.find('apb-name'), bubbles().map((x) => x.getAttribute('data-state') + ' ' + x.textContent),
    bubbles()[0].style.background, b.el.find('apb-q').textContent, !!b.el.find('apb-chev'), b.el.getAttribute('aria-label')],
  ['', true, ['doing 2', 'waiting 2', 'discussing 1', 'todo 2'], 'color-mix(in srgb, ' + bar.COLOR.doing + ' var(--apb-tint), transparent)', '3 to decide', true,
    'Work plan: 2 doing, 2 waiting, 1 discussing, 2 to do; 3 questions wait for your answer'],
  'with a summary it shows Plan, a bubble for each state with rows, tinted with its colour, "to decide", the arrow and a spoken label');
  eq([bubbles()[1].getAttribute('data-state'), bubbles()[1].style.background, Object.keys(bar.QUIET)],
    ['waiting', 'color-mix(in srgb, ' + bar.COLOR.waiting + ' var(--apb-quiet), transparent)', ['waiting']],
    'the waiting bubble alone is tinted at half the strength');
  const deep = (c, k) => 'color-mix(in srgb, ' + c + ', black var(--apb-deep-' + k + ', 0%))';
  eq(bubbles().map((x) => x.childNodes[0].style.color),
    [deep(bar.COLOR.doing, 'doing'), bar.COLOR.waiting, deep(bar.COLOR.discussing, 'discussing'), bar.COLOR.todo],
    'each bubble\'s icon has its state\'s colour, with black mixed into doing and discussing');
  b.fit(narrow);
  eq([b.el.getAttribute('data-compact'), !!b.el.find('apb-name'), bubbles().length, b.el.find('apb-q').textContent, !!b.el.find('apb-chev')],
    ['1', false, 4, '3', false], 'narrowed below the threshold it drops Plan and the arrow, keeps the bubbles, and "to decide" shows just the number');
  b.fit(bar.COMPACT_BELOW + 4);
  eq(b.el.getAttribute('data-compact'), '1', 'and stays compact just above the threshold');
  b.fit(wide);
  b.update(parked);
  eq([b.el.getAttribute('data-compact'), bubbles().length, !!b.el.find('apb-q')], ['0', 0, false], 'widened past the hysteresis it is full again; parked rows alone draw no bubble, and no question no "to decide"');
  b.update(finished);
  eq([b.el.find('apb-text').textContent, b.el.find('apb-text').className], ['All rows done', 'apb-text apb-dim'], 'with nothing open a check says All rows done');
  {
    const same = JSON.parse(JSON.stringify(busy));
    b.update(same);
    same.questions = 0;
    b.update(same);
    const kept = b.el.find('apb-q') && b.el.find('apb-q').textContent;
    b.update(JSON.parse(JSON.stringify(same)));
    eq([kept, !!b.el.find('apb-q')], ['3 to decide', false], 'the bar redraws for a new summary object, so one changed in place and handed in '
      + 'again at the same width keeps the old bar');
  }

  b.update(busy);
  b.el.fire('click');
  bubbles()[1].fire('click');
  b.el.find('apb-q').fire('click');
  b.el.fire('keydown', { key: 'Enter' });
  b.el.find('apb-q').fire('keydown', { key: 'Enter' });
  b.el.fire('keydown', { key: 'a' });
  eq(clicks, ['open', 'open', 'answer', 'open', 'answer'], 'a click or Enter on the bar or a bubble opens the plan; on "to decide" it answers, and does not also open the plan');

  const texts = () => (doc.body.childNodes[1] ? doc.body.childNodes[1].childNodes.map((c) => c.textContent) : null);
  b.el.fire('mouseover');
  eq(doc.body.childNodes.length, 1, 'a list waits a moment before it shows');
  await wait(bar.HOVER_MS + 50);
  const list = doc.body.childNodes[1];
  eq([list && list.getAttribute(bar.MARK + '-list'), texts().slice(0, 4), list && list.childNodes[3].style.paddingLeft, list.style.left, list.style.top],
    ['1', ['3.2 CLI: budget subcommand', '10 rows not done', '3 CLI', '3.2 CLI: budget subcommand'], '12px', '20px', '468px'],
    'the drawn list has the current row\'s title, the count of rows not done and the open rows, a child row indented 12 px, and sits just above the bar at its left edge');
  bubbles()[1].fire('mouseover');
  eq(texts(), ['2 waiting', '5 Report', '6 Fonts'], 'moved onto a bubble while a list shows, the list switches at once to that state\'s rows');
  b.el.find('apb-q').childNodes[1].fire('mouseover');
  eq(texts(), ['3 questions for you', '4 Skip negative amounts?', '7 This month or last?', '8 Names'], 'and moved onto "to decide", to the questions');
  eq(doc.body.childNodes[1].childNodes[1].childNodes[0].style.color, deep(bar.ASK, 'discussing'),
    'the question marks in that list have the amber of the discussing icon');
  b.el.fire('mouseleave');
  eq(doc.body.childNodes.length, 1, 'and it goes when the pointer leaves');
  b.el.fire('mouseover');
  await wait(bar.HOVER_MS + 50);
  b.update(null);
  eq([b.el.style.display, doc.body.childNodes.length], ['none', 1], 'a null summary hides the bar and its list');
  b.destroy();
  eq(doc.body.childNodes.length, 0, 'destroy() takes the bar out of the page');

  /* \u2500\u2500 The supervisor label at the right end \u2500\u2500 */
  {
    const lead = { sourceId: 'claude-code', sessionId: 'aaaa', title: 'Plus supervisor', open: true };
    const watcher = { sourceId: 'codex', sessionId: 'bbbb', title: 'Night watch', open: false };
    const withSup = (sup) => Object.assign({}, busy, { supervisors: sup });
    const opened = [], plain = [];
    const d2 = stand();
    const s = bar.create(d2, { onOpen: () => plain.push('open'), onSupervisor: (t) => opened.push(t) });
    d2.body.appendChild(s.el);
    s.fit(600);
    const label = () => s.el.find('apb-sup');
    const words = () => label() && label().find('apb-text').textContent;
    const dim = () => label() && label().find('apb-sup-dim') && label().find('apb-sup-dim').textContent;
    s.update(withSup({ lead, observers: [watcher], manages: 0 }));
    const parts = s.el.childNodes.map((c) => c.className);
    eq([words(), dim(), label().getAttribute('role'), parts.indexOf('apb-sup') === parts.length - 2, parts[parts.length - 1],
      s.model().lists.sup.rows.map((r) => r.text), s.model().lists.sup.head, /; Supervisor: Plus supervisor$/.test(s.el.getAttribute('aria-label'))],
    ['Supervisor: Plus supervisor', null, 'button', true, 'apb-chev', ['Plus supervisor (lead)', 'Night watch (observing, not open)'],
      'Supervisors of this conversation', true],
    'the label names the lead just before the arrow, and its hover lists every supervisor, lead first');
    label().fire('click');
    label().fire('keydown', { key: 'Enter' });
    const target = { sourceId: 'claude-code', sessionId: 'aaaa', title: 'Plus supervisor' };
    eq([opened, plain], [[target, target], []], 'a click or Enter on it opens the lead\'s conversation, and not the plan');
    s.update(withSup({ lead: Object.assign({}, lead, { open: false }), observers: [], manages: 0 }));
    eq([words(), dim(), s.model().supervisor.short], ['Supervisor: Plus supervisor', 'not open', 'Plus supervisor'], 'a lead with no window open is marked "not open"');
    {
      const t = label().find('apb-text');
      t.scrollWidth = 180; t.clientWidth = 90;
      s.fit(620);
      const crowded = words();
      t.scrollWidth = 60;
      s.fit(640);
      eq([crowded, words()], ['Plus supervisor', 'Supervisor: Plus supervisor'],
        'an overflowing label drops "Supervisor: " and gets it back once it fits');
      s.fit(600);
    }
    s.update(withSup({ lead: null, observers: [watcher], manages: 0 }));
    label().fire('click');
    eq([words(), label().getAttribute('role'), plain], ['No lead supervisor', null, ['open']],
      'with only observers it says "No lead supervisor", and a click on it opens the plan');
    s.update(withSup({ lead, observers: [], leading: [watcher], observing: [], manages: 1, self: { sourceId: 'claude-code', sessionId: 'sup' } }));
    eq([words(), s.model().lists.sup.head], ['Leads 1', 'Conversations this supervisor manages'],
      'with leading and observing, the label counts what the conversation manages, though it also has a lead');
    s.update(withSup({ lead, observers: [], manages: 3 }));
    eq([words(), s.model().lists.sup.head, s.model().lists.sup.rows], ['Manages 3 conversations', 'Manages 3 conversations', []],
      'with only `manages` from an older core, it says Manages 3 conversations');
    s.update(withSup({ lead: null, observers: [], manages: 1 }));
    eq(words(), 'Manages 1 conversation', 'one conversation in the singular');
    s.language('zh-cn');
    eq(words(), '\u7ba1\u7740 1 \u4e2a\u5bf9\u8bdd', 'language() switches it to Chinese right away');
    s.update(withSup({ lead: Object.assign({}, lead, { open: false }), observers: [watcher], manages: 0 }));
    eq([words(), dim(), s.model().lists.sup.rows.map((r) => r.text), label().lang, s.el.find('apb-q').textContent, s.el.find('apb-q').lang],
      ['\u4e3b\u7ba1\uff1aPlus supervisor', '\u672a\u6253\u5f00', ['Plus supervisor\uff08\u76d1\u7763\uff0c\u672a\u6253\u5f00\uff09', 'Night watch\uff08\u65c1\u89c2\uff0c\u672a\u6253\u5f00\uff09'], 'zh-CN', '3 \u5f85\u4f60\u5b9a', 'zh-CN'],
      'the label, "not open", the hover list and "to decide" in Chinese, marked as Simplified Chinese');
    s.update(withSup({ lead: null, observers: [watcher], manages: 0 }));
    eq(words(), '\u65e0\u4eba\u76d1\u7763', 'and no lead in Chinese');
    s.language('zh-TW');
    const twNone = words();
    s.update(withSup({ lead: Object.assign({}, lead, { open: false }), observers: [watcher], manages: 0 }));
    eq([twNone, words(), dim(), s.model().lists.sup.head, s.model().lists.sup.rows.map((r) => r.text), label().lang, s.el.find('apb-q').textContent, s.el.find('apb-q').lang],
      ['\u7121\u4eba\u76e3\u7763', '\u4e3b\u7ba1\uff1aPlus supervisor', '\u672a\u6253\u958b', '\u9019\u500b\u5c0d\u8a71\u7684\u4e3b\u7ba1', ['Plus supervisor\uff08\u76e3\u7763\uff0c\u672a\u6253\u958b\uff09', 'Night watch\uff08\u65c1\u89c0\uff0c\u672a\u6253\u958b\uff09'], 'zh-TW', '3 \u5f85\u4f60\u5b9a', 'zh-TW'],
      'zh-TW turns the label, its hover and "to decide" into Traditional Chinese, marked zh-TW');
    s.update(withSup({ lead: null, observers: [], manages: 2 }));
    eq(words(), '\u7ba1\u8457 2 \u500b\u5c0d\u8a71', 'and an older core\'s count too');
    s.language('zh-cn');
    s.fit(300);
    s.update(withSup({ lead, observers: [], manages: 0 }));
    eq(words(), 'Plus supervisor', 'a compact bar shows only the title');
    s.update(busy);
    eq([label(), s.model().lists.sup], [null, undefined], 'a summary without supervisors draws no label');
    s.destroy();
    const d3 = stand();
    const t = bar.create(d3, { onOpen: () => plain.push('open') });
    d3.body.appendChild(t.el);
    t.fit(600);
    t.update(withSup({ lead, observers: [], manages: 0 }));
    t.el.find('apb-sup').fire('click');
    eq([t.el.find('apb-sup').getAttribute('role'), plain.length], [null, 2], 'on a page without onSupervisor, the label is part of the bar');
    t.destroy();
  }

  /* \u2500\u2500 How the supervisor label gives way on a narrow bar \u2500\u2500 */
  {
    const d = stand();
    const s = bar.create(d, { onSupervisor: () => {} });
    d.body.appendChild(s.el);
    const shut = (title) => ({ sourceId: 'claude-code', sessionId: 'aaaa', title, open: false });
    const withSup = (sup) => Object.assign({}, busy, { supervisors: Object.assign({ observers: [], manages: 0 }, sup) });
    /* A stand-in layout: 7 pixels a character, a 14-pixel compass, 4-pixel gaps, 5 and 8 pixels of padding (5 each
       around the compass alone) and "not open" 45 pixels wide. `room` is the width the bar leaves the capsule. */
    let room = 0, w = 300, writes = 0;
    const label = () => s.el.find('apb-sup');
    const fitOf = () => label().getAttribute('data-fit');
    const measure = () => {
      const l = label(), t = l.find('apb-text'), proto = Object.getPrototypeOf(t), text = Object.getOwnPropertyDescriptor(proto, 'textContent');
      const words = () => fitOf() === 'all' || fitOf() === 'words', dim = () => fitOf() === 'all' && !!l.find('apb-sup-dim');
      const own = (e, k, get) => Object.defineProperty(e, k, { configurable: true, get });
      own(t, 'scrollWidth', () => (words() ? text.get.call(t).length * 7 : 0));
      own(t, 'clientWidth', () => (words() ? Math.min(text.get.call(t).length * 7, Math.max(0, room - 13 - 14 - 4 - (dim() ? 4 + 45 : 0))) : 0));
      own(l, 'scrollWidth', () => 24);
      own(l, 'clientWidth', () => Math.min(room, 24));
      Object.defineProperty(t, 'textContent', { configurable: true, get() { return text.get.call(this); }, set(v) { writes++; text.set.call(this, v); } });
      const set = l.setAttribute;
      l.setAttribute = function (k, v) { writes++; return set.call(this, k, v); };
    };
    /* Draws the bar at `width`, first with no measures and then with the stand-in layout, so that fitLabel() reads it. */
    const draw = (summary, width) => { s.fit(width); s.update(summary); measure(); w = width; };
    const at = (r) => { room = r; s.fit(w += 2); const t = label().find('apb-text'); return [fitOf(), t.textContent, t.clientWidth]; };
    draw(withSup({ lead: shut('Plus supervisor') }), 300);
    const steps = [at(185), at(120), at(110), at(61), at(20), at(185)];
    eq(steps, [['all', 'Plus supervisor', 105], ['all', 'Plus supervisor', 40], ['words', 'Plus supervisor', 79], ['icon', 'Plus supervisor', 0],
      ['none', 'Plus supervisor', 0], ['all', 'Plus supervisor', 105]],
    'a compact bar\'s label keeps "not open" while its title shows at least READABLE ems, then drops "not open", then its words, leaving the compass, then itself, and comes back whole once there is room');
    eq([bar.READABLE, /; Supervisor: Plus supervisor not open$/.test(s.el.getAttribute('aria-label')), s.model().lists.sup.rows[0].text],
      [3, true, 'Plus supervisor (lead, not open)'], 'the bar\'s spoken label and the hover list still say "not open" when the label has no room for it');
    writes = 0;
    at(185);
    eq(writes, 0, 'a label that fits whole is only measured, not written, on a new width');
    draw(withSup({ lead: shut('QA') }), 302);
    eq([at(94), at(80)], [['all', 'QA', 14], ['words', 'QA', 14]], 'a title shorter than READABLE that is shown whole keeps "not open" until "not open" itself has no room');
    draw(withSup({ lead: shut('Plus supervisor') }), 600);
    eq([at(120), at(110)], [['all', 'Plus supervisor', 40], ['words', 'Plus supervisor', 79]],
      'on a full bar "Supervisor: " goes first, and does not come back when "not open" goes');
    draw(withSup({ lead: null, leading: [shut('Export'), shut('Import'), shut('Docs')], observing: [shut('Tests'), shut('Fonts')], self: { sourceId: 'claude-code', sessionId: 'sup' } }), 300);
    eq([at(129), at(80), at(71), at(61)], [['all', 'Lead 3 \u00b7 Obs 2', 98], ['all', 'L3 \u00b7 O2', 49], ['all', 'L3 \u00b7 O2', 40], ['icon', 'L3 \u00b7 O2', 0]],
      'a supervisor\'s own label has no "not open", so after its shortest form it goes straight to the compass');
    s.destroy();
  }

  /* \u2500\u2500 A supervisor's own label: the conversations it leads and observes \u2500\u2500 */
  {
    const me = { sourceId: 'claude-code', sessionId: 'sup' };
    const conv = (id, title, open) => ({ sourceId: 'codex', sessionId: id, title, open });
    const leads = [conv('a', 'Export', true), conv('b', 'Import', false), conv('c', '', true)];
    const watches = [conv('d', 'Docs', false), conv('e', 'Tests', true)];
    const mine = (leading, observing, extra) => Object.assign({}, busy, { supervisors: Object.assign({ lead: null, observers: [], leading, observing,
      manages: leading.length + observing.length, self: me }, extra || {}) });
    const managed = [], plain = [];
    const d = stand();
    const m = bar.create(d, { onOpen: () => plain.push('open'), onManaged: (who) => managed.push(who) });
    d.body.appendChild(m.el);
    m.fit(600);
    const label = () => m.el.find('apb-sup');
    const words = () => label() && label().find('apb-text').textContent;
    m.update(mine(leads, watches));
    eq([words(), m.model().supervisor.short, m.model().supervisor.tiny, label().getAttribute('role'), label().getAttribute('aria-label'),
      !!label().find('apb-sup-dim'), /; Leads 3 \u00b7 Observes 2$/.test(m.el.getAttribute('aria-label'))],
    ['Leads 3 \u00b7 Observes 2', 'Lead 3 \u00b7 Obs 2', 'L3 \u00b7 O2', 'button', 'Choose the conversations this supervisor manages', false, true],
    'a supervisor\'s own label counts the conversations it leads and observes, has two shorter forms, and on a page with onManaged is a button');
    eq([m.model().lists.sup.head, m.model().lists.sup.rows.map((r) => r.text), m.model().lists.sup.more],
      ['Conversations this supervisor manages', ['Export (lead)', 'Import (lead, not open)', 'c (lead)', 'Docs (observing, not open)', 'Tests (observing)'], 0],
      'its hover lists the conversations it leads, then those it observes, each marked, with "not open" when no window shows it and the id for a title');
    {
      /* 8 pixels a character: the full label needs 160, the short form 112 and the shortest 56. */
      const t = label().find('apb-text');
      Object.defineProperty(t, 'scrollWidth', { get: () => t.textContent.length * 8 });
      const at = (room, width) => { t.clientWidth = room; m.fit(width); return words(); };
      eq([at(100, 620), at(120, 640), at(200, 660)], ['L3 \u00b7 O2', 'Lead 3 \u00b7 Obs 2', 'Leads 3 \u00b7 Observes 2'],
        'the label takes a shorter form only while the longer one overflows');
      m.fit(600);
    }
    m.update(mine(leads, []));
    const onlyLeads = words();
    m.update(mine([], watches));
    eq([onlyLeads, words(), m.model().lists.sup.rows.length], ['Leads 3', 'Observes 2', 2], 'a count of 0 is left out');
    label().fire('click');
    label().fire('keydown', { key: 'Enter' });
    m.el.fire('click');
    eq([managed, plain], [[me, me], ['open']], 'a click or Enter on it calls onManaged with the supervisor\'s own ids and does not open the plan; the rest of the bar still does');
    m.update(mine(leads, watches, { self: null }));
    label().fire('click');
    eq([label().getAttribute('role'), managed.length, plain], [null, 2, ['open', 'open']], 'a summary without `self` makes it part of the bar, which opens the plan');
    const many = (p, n) => Array.from({ length: n }, (_, i) => conv(p + i, p + i, true));
    m.update(mine(many('l', 33), many('o', 4)));
    const cut = m.model().lists.sup;
    m.update(mine(many('l', 28), many('o', 4)));
    const mixed = m.model().lists.sup;
    eq([cut.rows.length, cut.rows[29].text, cut.more, cut.tail, mixed.rows.slice(27).map((r) => r.text), mixed.more, mixed.tail],
      [bar.MAX_LIST, 'l29 (lead)', 7, 'and 7 more', ['l27 (lead)', 'o0 (observing)', 'o1 (observing)'], 2, 'and 2 more'],
      'its hover shows MAX_LIST rows, leads first, and ends with how many more');
    m.update(mine(many('l', 33), many('o', 4)));
    label().fire('mouseover');
    await wait(bar.HOVER_MS + 50);
    const box = d.body.childNodes[1];
    const lines = box ? box.childNodes.map((c) => c.textContent) : [];
    eq([lines[0], lines.length, lines[lines.length - 1]], ['Conversations this supervisor manages', 32, 'and 7 more'], 'on the page, the hover shows its heading, 30 rows and "and 7 more"');
    m.el.fire('mouseleave');
    m.language('zh-cn');
    const zhCut = m.model().lists.sup.tail;
    m.update(mine(leads, watches));
    eq([words(), m.model().supervisor.short, m.model().supervisor.tiny, m.model().lists.sup.head, m.model().lists.sup.rows.map((r) => r.text), zhCut],
      ['\u76d1\u7763 3 \u00b7 \u65c1\u89c2 2', '\u76d1 3 \u00b7 \u65c1 2', '\u76d13 \u00b7 \u65c12', '\u8fd9\u4e2a\u4e3b\u7ba1\u7ba1\u7740\u7684\u5bf9\u8bdd',
        ['Export\uff08\u76d1\u7763\uff09', 'Import\uff08\u76d1\u7763\uff0c\u672a\u6253\u5f00\uff09', 'c\uff08\u76d1\u7763\uff09', 'Docs\uff08\u65c1\u89c2\uff0c\u672a\u6253\u5f00\uff09', 'Tests\uff08\u65c1\u89c2\uff09'],
        '\u8fd8\u6709 7 \u6761'],
      'in Chinese the label and its hover use the Chinese words');
    m.language('zh-hk');
    m.update(mine(many('l', 33), many('o', 4)));
    const twCut = m.model().lists.sup.tail;
    m.update(mine(leads, watches));
    eq([words(), m.model().supervisor.short, m.model().supervisor.tiny, m.model().lists.sup.head, m.model().lists.sup.rows.map((r) => r.text), twCut,
      label().getAttribute('aria-label')],
      ['\u76e3\u7763 3 \u00b7 \u65c1\u89c0 2', '\u76e3 3 \u00b7 \u65c1 2', '\u76e33 \u00b7 \u65c12', '\u9019\u500b\u4e3b\u7ba1\u7ba1\u8457\u7684\u5c0d\u8a71',
        ['Export\uff08\u76e3\u7763\uff09', 'Import\uff08\u76e3\u7763\uff0c\u672a\u6253\u958b\uff09', 'c\uff08\u76e3\u7763\uff09', 'Docs\uff08\u65c1\u89c0\uff0c\u672a\u6253\u958b\uff09', 'Tests\uff08\u65c1\u89c0\uff09'],
        '\u9084\u6709 7 \u689d', '\u9078\u64c7\u9019\u500b\u4e3b\u7ba1\u7ba1\u8457\u7684\u5c0d\u8a71'],
      'for zh-hk the label, its hover and its aria-label are in Traditional Chinese');
    m.language('zh-cn');
    m.fit(300);
    const zhCompact = words();
    m.language('en');
    eq([zhCompact, words(), m.model().supervisor.short, m.model().supervisor.tiny], ['\u76d1 3 \u00b7 \u65c1 2', 'Lead 3 \u00b7 Obs 2', 'L3 \u00b7 O2', ''],
      'a compact bar shows the short form, in either language, and has only the shortest to fall back on');
    m.destroy();
    const d2 = stand();
    const n = bar.create(d2, { onOpen: () => plain.push('open') });
    d2.body.appendChild(n.el);
    n.fit(600);
    n.update(mine(leads, watches));
    n.el.find('apb-sup').fire('click');
    eq([n.el.find('apb-sup').getAttribute('role'), managed.length, plain.length], [null, 2, 3], 'on a page without onManaged, a click on it opens the plan');
    n.destroy();
  }
};
