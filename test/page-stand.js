// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* Just enough of a document for the plan bar (shared/page/plan-bar.js) under Node: elements with children, attributes, text, style and events that bubble. */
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

module.exports = { stand };
