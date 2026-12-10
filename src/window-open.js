// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Bringing a conversation to the front from a window that does not have it open: the window asks, and the window that
 * has it brings the conversation to the front.
 *
 * A request is a file in OPEN_DIR under sharedHome(), which every window of every VS Code product on this machine
 * reads, as answers are (src/answers.js). A window that shows the conversation takes the request by renaming
 * <id>.json to <id>.taken, which only one window can do, has the source reveal the conversation, brings its own window
 * to the front with VS Code's command line, and writes <id>.done. The asking window waits for that file and withdraws a
 * request nobody took by renaming it to <id>.gone, so that no window takes it after the asker has said nobody had the
 * conversation.
 *
 * For an answer to a conversation that is not running, a window asks the same way, with a request of kind 'answer'
 * (prepareElsewhere). The window that takes it opens the conversation in the background and says in <id>.done whether
 * the conversation can take messages. A request of kind 'close' (closeElsewhere) goes to the window that shows the
 * conversation, which closes it there and says in <id>.done how that went. A request with a kind has a format of its
 * own, KINDED, so that a window of a build that only brings conversations to the front leaves it alone, and a window
 * leaves alone a kind it does not know: every build that reads KINDED also checks the kind.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { writeAtomic, sharedHome } = require('./files');

const OPEN_DIR = 'open';
const FORMAT = 1;
const KINDED = 2;
const KINDS = ['answer', 'close'];
/* How long an asking window waits for another to take its request. */
const WAIT_MS = 5000;
const READY_MS = 120000;
const READY_SLACK_MS = 5000;
/* How long the window that took a close request has to say how it went: reading the source's list (3 seconds) and the
   source's answer (20 seconds), with time to spare. */
const CLOSE_MS = 25000;
/* Files older than this are deleted. */
const KEEP_MS = 600000;
const NAME = /^[0-9a-z]+-[0-9a-f]{8}$/;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * `here(sourceId, sessionId)` answers whether this window shows that conversation;
 * `reveal(sourceId, sessionId, row)` brings it to the front in this window, resolving to true on success; `front()`
 * brings this window itself to the front. For answers, `canPrepare(sourceId, sessionId)` is true also when this
 * window can open that conversation, and `prepare(sourceId, sessionId, row)` opens it here and resolves
 * { ready, reason, opened, shown } once the conversation can take a message or the attempt fails: `opened` when it is
 * open here now, `shown` when it already was before the request. For closing, `canClose(sourceId, sessionId)` says
 * whether this window shows that conversation and can close it, and `close(sourceId, sessionId, confirmed)` resolves
 * { outcome, reason } as closeConversation() in src/views.js gives them.
 */
function createWindowOpen({ dir = path.join(sharedHome(), OPEN_DIR), windowId, here, reveal, front = () => {}, now = Date.now,
  waitMs = WAIT_MS, every = 200, log = () => {}, canPrepare = () => false,
  prepare = async () => ({ ready: false, reason: 'this window cannot open conversations for answers' }), readyMs = READY_MS,
  canClose = () => false, close = async () => ({ outcome: 'failed', reason: 'this window cannot close conversations' }), closeMs = CLOSE_MS }) {
  let closed = false;
  const fresh = () => `${now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

  /* Resolves 'here', 'there' (another window took it) or 'nowhere'. With `elsewhere`, for a conversation known to be
     shown by another window, this window does not try to show it first. */
  async function open(target, { elsewhere = false } = {}) {
    const row = { title: String(target.title || ''), cwd: String(target.cwd || '') };
    let shown = false;
    if (!elsewhere) { try { shown = (await reveal(target.sourceId, target.sessionId, row)) === true; } catch (_) { shown = false; } }
    if (shown) return 'here';
    const id = `${now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const file = (ext) => path.join(dir, id + ext);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeAtomic(file('.json'), JSON.stringify({ format: FORMAT, at: now(), from: windowId, sourceId: target.sourceId,
        sessionId: target.sessionId, title: row.title, cwd: row.cwd }) + '\n', 0o600);
    } catch (e) { log('open: writing the request: ' + ((e && e.message) || e)); return 'nowhere'; }
    const end = now() + waitMs;
    while (now() < end && !closed) {
      if (fs.existsSync(file('.done'))) return 'there';
      await sleep(every);
    }
    if (fs.existsSync(file('.done'))) return 'there';
    try { fs.renameSync(file('.json'), file('.gone')); return 'nowhere'; } catch (_) {
      /* Taken in the last moment: it is being brought to the front. */
      return 'there';
    }
  }

  /*
   * Writes a request of `kind` and waits for its <id>.done: for another window to take it within waitMs, then for its
   * answer within `answerMs`. Resolves { taken: false } when no window took it, the <id>.done read by `said` when one
   * came, else `late(closed)`.
   */
  async function ask(kind, fields, answerMs, said, late) {
    const id = fresh();
    const file = (ext) => path.join(dir, id + ext);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeAtomic(file('.json'), JSON.stringify(Object.assign({ format: KINDED, kind, at: now(), from: windowId }, fields)) + '\n', 0o600);
    } catch (e) { log('open: writing the request: ' + ((e && e.message) || e)); return { taken: false }; }
    const answer = () => { const d = readJson(file('.done')); return d ? said(d) : null; };
    const takeBy = now() + waitMs, end = takeBy + answerMs;
    let taken = false;
    while (!closed && now() < end) {
      const d = answer();
      if (d) return d;
      if (!taken && now() >= takeBy) {
        try { fs.renameSync(file('.json'), file('.gone')); return { taken: false }; } catch (_) { taken = true; }
      }
      await sleep(every);
    }
    const d = answer();
    if (d) return d;
    if (!taken) { try { fs.renameSync(file('.json'), file('.gone')); return { taken: false }; } catch (_) { /* taken after all */ } }
    return late(closed);
  }
  const reasonIn = (d) => (typeof d.reason === 'string' ? d.reason.slice(0, 200) : '');

  /*
   * Asks another window to have the conversation ready for an answer. Resolves { taken: false } when no window took the
   * request in time, else { taken: true, ready, reason, opened, shown }; a window of an earlier build writes no `opened`
   * or `shown`, and they read as `ready` and false.
   */
  function prepareElsewhere(target) {
    return ask('answer', { sourceId: target.sourceId, sessionId: target.sessionId, title: String(target.title || ''), cwd: String(target.cwd || '') },
      readyMs + READY_SLACK_MS,
      (d) => ({ taken: true, ready: d.ready === true, reason: reasonIn(d), opened: typeof d.opened === 'boolean' ? d.opened : d.ready === true, shown: d.shown === true }),
      (gone) => ({ taken: true, ready: false, opened: false, shown: false, reason: gone ? 'this window closed before the window that took the request answered'
        : `the window that took it did not answer within ${Math.round((readyMs + READY_SLACK_MS) / 1000)} seconds` }));
  }

  /*
   * Asks the window that shows the conversation to close it there. Resolves { taken: false } when no window took the
   * request in time, else { taken: true, outcome, reason }, the outcome 'uncertain' when that window did not answer.
   */
  function closeElsewhere(target) {
    return ask('close', { sourceId: target.sourceId, sessionId: target.sessionId, confirmed: target.confirmed === true }, closeMs,
      (d) => ({ taken: true, outcome: typeof d.outcome === 'string' ? d.outcome : 'failed', reason: reasonIn(d) }),
      (gone) => ({ taken: true, outcome: 'uncertain', reason: gone ? 'this window closed before the window that took the request answered'
        : `the window that took it did not answer within ${Math.round(closeMs / 1000)} seconds; it may have closed it` }));
  }

  /* For a request this window has taken: the work is done in the background, so that the requests after it are not
     held up meanwhile, and `<id>.done` gets what `run` resolves, or `failed(reason)` when it throws. */
  function carry(id, run, failed) {
    const done = (fields) => {
      try { writeAtomic(path.join(dir, id + '.done'), JSON.stringify(Object.assign({ format: KINDED, at: now(), by: windowId }, fields)) + '\n', 0o600); }
      catch (e) { log('open: writing the outcome: ' + ((e && e.message) || e)); }
    };
    Promise.resolve().then(run).then(done, (e) => done(failed(String((e && e.message) || e).slice(0, 200))));
  }
  const prepareTaken = (id, r) => carry(id, async () => {
    const p = await prepare(r.sourceId, r.sessionId, { title: String(r.title || ''), cwd: String(r.cwd || '') });
    const ready = !!p && p.ready === true;
    return { ready, reason: p && typeof p.reason === 'string' ? p.reason : '', opened: p && typeof p.opened === 'boolean' ? p.opened : ready, shown: !!p && p.shown === true };
  }, (reason) => ({ ready: false, reason, opened: false, shown: false }));
  const closeTaken = (id, r) => carry(id, async () => {
    const c = await close(r.sourceId, r.sessionId, r.confirmed === true);
    return { outcome: c && typeof c.outcome === 'string' ? c.outcome : 'failed', reason: c && typeof c.reason === 'string' ? c.reason : '' };
  }, (reason) => ({ outcome: 'failed', reason }));

  /* Takes the requests for conversations this window shows. Called on a change in the folder and on a timer. */
  async function take() {
    if (closed) return 0;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return 0; }
    let taken = 0;
    for (const n of names) {
      const full = path.join(dir, n);
      const id = n.replace(/\.(json|taken|done|gone)$/, '');
      if (!NAME.test(id)) continue;
      let st = null;
      try { st = fs.statSync(full); } catch (_) { continue; }
      if (now() - st.mtimeMs > KEEP_MS) { try { fs.unlinkSync(full); } catch (_) { /* gone */ } continue; }
      if (!n.endsWith('.json')) continue;
      const r = readJson(full);
      const kind = !!r && r.format === KINDED && KINDS.includes(r.kind) ? r.kind : '';
      if (!r || (r.format !== FORMAT && !kind) || r.from === windowId || typeof r.sourceId !== 'string' || typeof r.sessionId !== 'string') continue;
      if (now() - r.at > waitMs) continue;
      let mine = false;
      try {
        mine = (kind === 'answer' ? canPrepare(r.sourceId, r.sessionId) : kind === 'close' ? canClose(r.sourceId, r.sessionId) : here(r.sourceId, r.sessionId)) === true;
      } catch (_) { mine = false; }
      if (!mine) continue;
      try { fs.renameSync(full, path.join(dir, id + '.taken')); } catch (_) { continue; }
      if (kind === 'answer') { prepareTaken(id, r); taken++; continue; }
      if (kind === 'close') { closeTaken(id, r); taken++; continue; }
      let shown = false;
      try { shown = (await reveal(r.sourceId, r.sessionId, { title: String(r.title || ''), cwd: String(r.cwd || '') })) === true; } catch (_) { shown = false; }
      if (shown) { try { front(); } catch (e) { log('open: bringing this window to the front: ' + ((e && e.message) || e)); } }
      try { writeAtomic(path.join(dir, id + '.done'), JSON.stringify({ format: FORMAT, at: now(), by: windowId, shown }) + '\n', 0o600); } catch (_) { /* it says nobody had it */ }
      taken++;
    }
    return taken;
  }

  return { open, prepareElsewhere, closeElsewhere, take, dispose() { closed = true; } };
}

/*
 * Brings this window to the front. VS Code gives an extension no call for that, but its command line opening the
 * window's own folder or workspace file focuses the window that has it open. In a remote window the command line is
 * the one the remote server provides, which asks the local VS Code to do the same.
 */
function bringToFront(vscode, log = () => {}) {
  const cp = require('child_process');
  const ws = vscode.workspace.workspaceFile;
  const folder = (vscode.workspace.workspaceFolders || [])[0];
  const target = ws && ws.scheme !== 'untitled' ? ws : (!ws && folder ? folder.uri : null);
  if (!target || target.scheme !== 'file') return false;
  const name = process.platform === 'win32' ? 'code.cmd' : 'code';
  const root = vscode.env.appRoot || '';
  /* A remote server keeps it in its root, the macOS app under appRoot, and the Linux and Windows desktop builds two
     levels up, beside resources/app. */
  const cli = [path.join(root, 'bin', 'remote-cli', name), path.join(root, 'bin', name), path.join(root, '..', '..', 'bin', name)]
    .find((p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
  if (!cli) { log('open: no command line found to bring this window to the front'); return false; }
  cp.execFile(cli, [target.fsPath], { timeout: 15000, shell: process.platform === 'win32', windowsHide: true },
    (e) => { if (e) log('open: bringing this window to the front: ' + e.message); });
  return true;
}

module.exports = { createWindowOpen, bringToFront, OPEN_DIR, WAIT_MS, KEEP_MS, READY_MS, CLOSE_MS, FORMAT, KINDED };
