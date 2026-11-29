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
 * An answer to a conversation that is not running asks the same way, with a request of kind 'answer' (prepareElsewhere):
 * the window that shows the conversation, or can open it, takes it, opens the conversation without coming to the front,
 * waits until it can take a message, and says in <id>.done whether it can. Such a request has a format of its own, so
 * that a window of a build that only brings conversations to the front leaves it alone.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { writeAtomic, sharedHome } = require('./files');

const OPEN_DIR = 'open';
const FORMAT = 1;
const ANSWER_FORMAT = 2;
/* How long an asking window waits for another to take its request. */
const WAIT_MS = 5000;
/* How long a window that opened a conversation for an answer waits for it to take messages, and how much longer the
   asking window waits for that window to say so. */
const READY_MS = 120000;
const READY_SLACK_MS = 5000;
/* Files older than this are deleted. */
const KEEP_MS = 600000;
const NAME = /^[0-9a-z]+-[0-9a-f]{8}$/;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * `here(sourceId, sessionId)` answers whether this window shows that conversation;
 * `reveal(sourceId, sessionId, row)` brings it to the front in this window and resolves true when it did; `front()`
 * brings this window itself to the front. For answers, `canPrepare(sourceId, sessionId)` answers whether this window
 * shows that conversation or can open it, and `prepare(sourceId, sessionId, row)` opens it here and resolves
 * { ready, reason } once it can take a message or will not.
 */
function createWindowOpen({ dir = path.join(sharedHome(), OPEN_DIR), windowId, here, reveal, front = () => {}, now = Date.now,
  waitMs = WAIT_MS, every = 200, log = () => {}, canPrepare = () => false,
  prepare = async () => ({ ready: false, reason: 'this window cannot open conversations for answers' }), readyMs = READY_MS }) {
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
   * Asks the window that shows the conversation, or can open it, to have it ready for an answer. Resolves
   * { taken: false } when no window took the request in time, else { taken: true, ready, reason }.
   */
  async function prepareElsewhere(target) {
    const id = fresh();
    const file = (ext) => path.join(dir, id + ext);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeAtomic(file('.json'), JSON.stringify({ format: ANSWER_FORMAT, kind: 'answer', at: now(), from: windowId, sourceId: target.sourceId,
        sessionId: target.sessionId, title: String(target.title || ''), cwd: String(target.cwd || '') }) + '\n', 0o600);
    } catch (e) { log('open: writing the request: ' + ((e && e.message) || e)); return { taken: false }; }
    const said = () => {
      const d = readJson(file('.done'));
      return d ? { taken: true, ready: d.ready === true, reason: typeof d.reason === 'string' ? d.reason.slice(0, 200) : '' } : null;
    };
    const takeBy = now() + waitMs, end = takeBy + readyMs + READY_SLACK_MS;
    let taken = false;
    while (!closed && now() < end) {
      const d = said();
      if (d) return d;
      if (!taken && now() >= takeBy) {
        try { fs.renameSync(file('.json'), file('.gone')); return { taken: false }; } catch (_) { taken = true; }
      }
      await sleep(every);
    }
    const d = said();
    if (d) return d;
    if (!taken) { try { fs.renameSync(file('.json'), file('.gone')); return { taken: false }; } catch (_) { /* taken after all */ } }
    return { taken: true, ready: false, reason: closed ? 'this window closed before the window that took it said whether the conversation could take messages'
      : `the window that took it did not say within ${Math.round((readyMs + READY_SLACK_MS) / 1000)} seconds whether the conversation could take messages` };
  }

  /* A taken answer request: opened in the background, so that the requests after it are not held up while the
     conversation loads. */
  function prepareTaken(id, r) {
    const done = (ready, reason) => {
      try { writeAtomic(path.join(dir, id + '.done'), JSON.stringify({ format: ANSWER_FORMAT, at: now(), by: windowId, ready, reason }) + '\n', 0o600); }
      catch (e) { log('open: writing the outcome: ' + ((e && e.message) || e)); }
    };
    Promise.resolve().then(() => prepare(r.sourceId, r.sessionId, { title: String(r.title || ''), cwd: String(r.cwd || '') }))
      .then((p) => done(!!p && p.ready === true, p && typeof p.reason === 'string' ? p.reason : ''),
        (e) => done(false, String((e && e.message) || e).slice(0, 200)));
  }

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
      const forAnswer = !!r && r.format === ANSWER_FORMAT && r.kind === 'answer';
      if (!r || (r.format !== FORMAT && !forAnswer) || r.from === windowId || typeof r.sourceId !== 'string' || typeof r.sessionId !== 'string') continue;
      if (now() - r.at > waitMs) continue;
      let mine = false;
      try { mine = (forAnswer ? canPrepare(r.sourceId, r.sessionId) : here(r.sourceId, r.sessionId)) === true; } catch (_) { mine = false; }
      if (!mine) continue;
      try { fs.renameSync(full, path.join(dir, id + '.taken')); } catch (_) { continue; }
      if (forAnswer) { prepareTaken(id, r); taken++; continue; }
      let shown = false;
      try { shown = (await reveal(r.sourceId, r.sessionId, { title: String(r.title || ''), cwd: String(r.cwd || '') })) === true; } catch (_) { shown = false; }
      if (shown) { try { front(); } catch (e) { log('open: bringing this window to the front: ' + ((e && e.message) || e)); } }
      try { writeAtomic(path.join(dir, id + '.done'), JSON.stringify({ format: FORMAT, at: now(), by: windowId, shown }) + '\n', 0o600); } catch (_) { /* it says nobody had it */ }
      taken++;
    }
    return taken;
  }

  return { open, prepareElsewhere, take, dispose() { closed = true; } };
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

module.exports = { createWindowOpen, bringToFront, OPEN_DIR, WAIT_MS, KEEP_MS, READY_MS };
