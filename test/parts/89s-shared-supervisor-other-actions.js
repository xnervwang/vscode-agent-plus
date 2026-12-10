// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A Claude Code supervisor's --close, --resume and --archive for another agent's conversation, named by its key
 * (shared/plugin/claude/steward-relay.py): each writes its request for the window that shows the supervisor, which
 * passes it to Agent Plus, as for a Claude Code conversation; --resume skips the search for a Claude Code
 * conversation's folder, and --archive takes session ids and keys together. An observer's request is refused before
 * anything is written, and so is one for a key whose agent a supervisor cannot act on. A small stand-in for a window
 * answers the requests.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const LEAD = S(1), OBS = S(2), M = S(4);
const CX = 'codex:019a-Thread1', OC = 'opencode-plus:ses_Managed03', WATCHED = 'codex:Watched2';

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here, so a supervisor\'s close, resume and archive of another agent\'s conversation were not checked'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('other-actions-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: tmp('other-actions-config') };

  const data = tmp('other-actions-data');
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify({ version: 5,
    stewards: {
      [LEAD]: { manages: [M, CX, OC, WATCHED], at: 1, title: 'Release supervisor', names: { [M]: 'Fix the build', [CX]: 'Port the parser', [OC]: 'Docs pass', [WATCHED]: 'Bench' } },
      [OBS]: { manages: [CX, WATCHED], at: 2, title: 'Night supervisor', names: { [CX]: 'Port the parser', [WATCHED]: 'Bench' } },
    },
    leads: { [M]: { lead: LEAD, term: 1, at: 1, why: 'first' }, [CX]: { lead: LEAD, term: 3, at: 1, why: 'first' },
      [OC]: { lead: LEAD, term: 2, at: 1, why: 'first' }, [WATCHED]: { lead: LEAD, term: 1, at: 1, why: 'first' } } }));
  fs.mkdirSync(path.join(data, 'windows'), { recursive: true });
  fs.writeFileSync(path.join(data, 'windows', `${process.pid}.json`),
    JSON.stringify({ pid: process.pid, at: Date.now(), name: 'Main', folders: [], sessions: [LEAD, OBS, M] }));
  const dir = path.join(data, 'relay');
  fs.mkdirSync(dir, { recursive: true });

  /* Runs steward-relay.py as supervisor `as`; with `answer`, a window takes each request and answers with what it
     returns. Without it, no window takes any request, and the script waits one second instead of its usual time. */
  const relay = async (as, args, { input = '', answer } = {}) => {
    const f = path.join(tmp('other-actions-input'), 'input.txt');
    fs.writeFileSync(f, input);
    const fd = fs.openSync(f, 'r');
    const quick = ['import importlib.util, sys',
      'spec = importlib.util.spec_from_file_location("relay", sys.argv[1])',
      'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
      'm.WAIT_SECONDS = m.OTHER_WAIT_SECONDS = m.RESUME_WAIT_SECONDS = 1',
      'sys.exit(m.main(["steward-relay.py"] + sys.argv[2:]))'].join('\n');
    const kid = cp.spawn(python, answer ? ['-B', path.join(hooks, 'steward-relay.py'), ...args, data] : ['-B', '-c', quick, path.join(hooks, 'steward-relay.py'), ...args, data],
      { env: { ...env, CLAUDE_CODE_SESSION_ID: as }, stdio: [fd, 'pipe', 'pipe'] });
    fs.closeSync(fd);
    let out = '', err = '';
    kid.stdout.on('data', (d) => { out += d; });
    kid.stderr.on('data', (d) => { err += d; });
    const asked = [];
    const timer = setInterval(() => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        let req;
        try { req = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (_) { continue; }
        if (!answer) { if (!asked.some((x) => x.id === req.id)) asked.push(req); continue; }
        fs.unlinkSync(path.join(dir, n));
        asked.push(req);
        fs.writeFileSync(path.join(dir, m[1] + '.result.json'), JSON.stringify(answer(req)));
      }
    }, 40);
    const code = await new Promise((r) => kid.on('close', r));
    clearInterval(timer);
    return { code, out: out.trim(), err, asked };
  };

  /* --close */
  {
    const closed = await relay(LEAD, ['--close', CX], { answer: () => ({ outcome: 'submitted', reason: '' }) });
    const confirmed = await relay(LEAD, ['--close', '--confirmed', OC], { answer: () => ({ outcome: 'submitted', reason: '' }) });
    const busy = await relay(LEAD, ['--close', CX], { answer: () => ({ outcome: 'refused',
      reason: 'busy: it is working; ask the user, and run --close --confirmed if they still want it closed' }) });
    const pick = (r) => { const q = r.asked[0] || {}; return [q.action, q.to, q.source, q.confirmed === true, q.steward, q.term, q.text]; };
    eq([closed.code, closed.out, pick(closed), confirmed.code, pick(confirmed)],
      [0, 'Closed: the conversation\'s tab was closed; it is not deleted and can be opened again from the session list.',
        ['close', CX, 'codex', false, LEAD, 3, ''], 0, ['close', OC, 'opencode-plus', true, LEAD, 2, '']],
      '--close of a Codex or OpenCode conversation writes a request for its key, with --confirmed when given, and prints that it was closed');
    eq([busy.code, busy.out], [1, 'Not done: busy: it is working; ask the user, and run --close --confirmed if they still want it closed'],
      'when the window refuses a close because the conversation is busy, the script prints the window\'s reason');
  }

  /* --resume */
  {
    const text = 'Carry on with the parser.';
    const sent = await relay(LEAD, ['--resume', CX], { input: text, answer: () => ({ outcome: 'submitted', reason: '', opened: true }) });
    const bare = await relay(LEAD, ['--resume', OC], { answer: () => ({ outcome: 'submitted', reason: '', opened: true }) });
    const unsent = await relay(LEAD, ['--resume', CX], { input: text, answer: () => ({ outcome: 'notReceived', reason: 'it is waiting for the user', opened: true }) });
    const open = await relay(LEAD, ['--resume', CX], { input: text, answer: () => ({ outcome: 'refused', reason: 'a VS Code window shows it already; a plain send reaches it there' }) });
    const req = sent.asked[0] || {};
    eq([sent.code, sent.out, [req.action, req.to, req.source, req.text, req.term]],
      [0, 'Opened: the conversation was opened in a VS Code window, and the message was typed into its input and sent as the user\'s message.',
        ['resume', CX, 'codex', text, 3]],
      '--resume of a Codex conversation writes its request without looking for a Claude Code transcript, and says it was opened and the message sent');
    eq([bare.code, bare.out, (bare.asked[0] || {}).text], [0, 'Opened: the conversation was opened in a VS Code window.', ''],
      'with no here-document it only opens the conversation');
    eq([unsent.code, unsent.out, open.code, open.out],
      [1, 'Opened in a VS Code window, but the message was not sent: it is waiting for the user.', 1,
        'Not done: a VS Code window shows it already; a plain send reaches it there'],
      'and it says when the message was not sent, or when the conversation was open already');
  }

  /* --archive takes session ids and keys together. */
  {
    const mixed = await relay(LEAD, ['--archive', M, CX, OC], { answer: (r) => ({ outcome: 'archived', reason: '',
      results: r.ids.map((id) => ({ sessionId: id, outcome: id === OC ? 'refused' : 'archived', reason: id === OC ? 'it is running background work' : '' })) }) });
    const req = mixed.asked[0] || {};
    eq([mixed.code, mixed.out.split('\n'), [req.action, req.to, req.ids, req.terms]],
      [1, [`Archived: ${M}.`, `Archived: ${CX}.`, `Not archived: ${OC}: it is running background work.`],
        ['archive', M, [M, CX, OC], { [M]: 1, [CX]: 3, [OC]: 2 }]],
      '--archive names session ids and keys in one request, each with its lead term, and prints one line for each');
    const foreign = await relay(LEAD, ['--archive', M, 'zed:abc']);
    const junk = await relay(LEAD, ['--archive', 'not a key']);
    eq([foreign.code, foreign.out, foreign.asked.length, junk.code, junk.out],
      [1, 'Not done: a supervisor cannot act on conversations of zed.', 0, 1, 'Not done: not a key is neither a Claude Code session id nor a key.'],
      'a key whose agent a supervisor cannot act on, or a name that is neither an id nor a key, stops it before anything is written');
  }

  /* Refused before a request is written. */
  {
    const why = `"Port the parser" is led by "Release supervisor" (${LEAD}); you observe it. To act on it, run steward-relay.py --take-lead ${CX} --ask and ask the user.`;
    const runs = [await relay(OBS, ['--close', CX]), await relay(OBS, ['--resume', CX], { input: 'Go on.' })];
    const archived = await relay(OBS, ['--archive', CX]);
    eq([runs.map((r) => [r.code, r.out, r.asked.length]), [archived.code, archived.out, archived.asked.length]],
      [[[1, `Not done: ${why}`, 0], [1, `Not done: ${why}`, 0]], [1, `Not archived: "Port the parser" (${CX}): ${why}`, 0]],
      'an observer\'s close, resume and archive of another agent\'s conversation are refused before anything is written, naming the lead');
    const foreign = await relay(LEAD, ['--close', 'zed:abc']);
    eq([foreign.code, foreign.out, foreign.asked.length], [1, 'Not done: a supervisor cannot send to conversations of zed.', 0],
      '--close refuses a key whose agent a supervisor cannot act on');
  }

  /* No window takes it. */
  {
    const untaken = await relay(LEAD, ['--resume', WATCHED]);
    eq([untaken.code, untaken.out.startsWith('Not done: no VS Code window showing this supervisor conversation took the request.')], [1, true],
      'a resume of another agent\'s conversation that no window takes says that no window showing this supervisor took it');
  }
};
