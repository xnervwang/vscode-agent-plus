// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The channel between a stand-in module (in the process of test/vscode/peers.js) and its stand-in extension (in the
 * window's extension host): request and answer files in a folder of the module's own, as helper/extension.js does it
 * for ui.js. The module's start() makes the folder and its settings() name it in the user settings, where the extension
 * reads it, as a real module names the port of its fake backend.
 *
 * ask() writes <id>.req.json and waits for <id>.res.json. serve() takes each request by renaming it, so that two
 * extension hosts never answer one, and runs the handler of its `op`.
 */
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const write = (dir, name, value) => {
  const tmp = path.join(dir, `.${name}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, path.join(dir, name));
};

function client(dir) {
  fs.mkdirSync(dir, { recursive: true });
  let next = 0;
  return async (op, arg, ms = 30000) => {
    const id = `q${process.pid}-${++next}`;
    write(dir, `${id}.req.json`, { op, arg });
    const res = path.join(dir, `${id}.res.json`);
    const end = Date.now() + ms;
    while (!fs.existsSync(res)) {
      if (Date.now() > end) {
        try { fs.unlinkSync(path.join(dir, `${id}.req.json`)); } catch (_) { /* taken meanwhile */ }
        throw new Error(`the stand-in extension gave no answer to ${op} in ${ms / 1000} s`);
      }
      await sleep(100);
    }
    const r = JSON.parse(fs.readFileSync(res, 'utf8'));
    fs.unlinkSync(res);
    if (!r.ok) throw new Error(`the stand-in extension, on ${op}: ${r.error}`);
    return r.value;
  };
}

/* Answers requests in `dir` with handlers[op](arg); returns a disposable. */
function serve(dir, handlers) {
  const busy = new Set();
  const take = async (name) => {
    const id = name.slice(0, -'.req.json'.length);
    const taken = path.join(dir, `${id}.taken-${process.pid}`);
    try { fs.renameSync(path.join(dir, name), taken); } catch (_) { return; }
    let reply;
    try {
      const { op, arg } = JSON.parse(fs.readFileSync(taken, 'utf8'));
      if (typeof handlers[op] !== 'function') throw new Error(`no such request: ${op}`);
      reply = { ok: true, value: await handlers[op](arg) };
    } catch (e) {
      reply = { ok: false, error: String((e && e.stack) || e) };
    }
    try { write(dir, `${id}.res.json`, reply === undefined ? null : reply); } catch (_) { /* the asker has gone */ }
    try { fs.unlinkSync(taken); } catch (_) { /* gone */ }
  };
  const timer = setInterval(() => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return; }
    for (const n of names) {
      if (!n.endsWith('.req.json') || busy.has(n)) continue;
      busy.add(n);
      take(n).finally(() => busy.delete(n));
    }
  }, 100);
  return { dispose: () => clearInterval(timer) };
}

module.exports = { client, serve, sleep };
