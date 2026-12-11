// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Conversations that a supervisor's "New conversations" switch added ("byNew" in stewards.json): steward_table.py
 * reads them, steward.py marks their lines and names each one once, with the other supervisors and the summaries of
 * their plans, and steward-relay.py --transfer --auto moves one of them, and nothing else, without the user's request.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const SUP = S(1), PE = S(2), N1 = S(4), N2 = S(5), T1 = S(6), N3 = S(7), NOBODY = S(9), CODEX = 'codex:thr-docs';
const JOINED = 'Joined your list through New conversations since your previous turn:';

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here, so the New conversations routing checks were skipped'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('route-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) {
    fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
  }
  const config = tmp('route-config');
  fs.mkdirSync(path.join(config, 'sessions'), { recursive: true });
  /* A running claude process for N1, so that its folder is known. */
  fs.writeFileSync(path.join(config, 'sessions', `${process.pid}.json`),
    JSON.stringify({ pid: process.pid, sessionId: N1, cwd: '/work/pe-engine', status: 'idle' }));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: config };
  const py = (body) => {
    const r = cp.spawnSync(python, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(hooks)})\n${body}`],
      { encoding: 'utf8', env });
    try { return JSON.parse(r.stdout); } catch (_) { return { status: r.status, err: (r.stderr || '').slice(-600) }; }
  };
  const names = { [N1]: 'Engine export test', [N2]: 'Lunch menu', [T1]: 'Ticked by the user', [N3]: 'Another new one' };
  const write = (d, byNew, { others = true, manages = [N1, N2, T1] } = {}) => {
    const stewards = { [SUP]: { manages, at: 1, title: 'Default supervisor', newSince: 1000, names, byNew } };
    if (others) {
      stewards[PE] = { manages: [S(8)], at: 2, title: 'PE supervisor', names: { [S(8)]: 'PE work' } };
      stewards[CODEX] = { manages: [S(3)], at: 3, title: 'Docs helper', names: { [S(3)]: 'Docs' } };
    }
    const leads = Object.fromEntries(manages.map((m) => [m, { lead: SUP, term: 1, at: 1, why: 'new' }]));
    fs.writeFileSync(path.join(d, 'stewards.json'), JSON.stringify({ version: 5, stewards, leads }));
  };
  const world = (byNew, opts) => {
    const d = tmp('route-data');
    write(d, byNew, opts);
    fs.writeFileSync(path.join(d, `${PE}.json`), JSON.stringify({ nodes: [],
      brief: { summary: 'Parallel export: engine changes, export tests and benchmarks.', summaryAt: '2026-01-01T00:00:00+00:00' } }));
    fs.mkdirSync(path.join(d, 'relay'), { recursive: true });
    return d;
  };
  const turn = (d, record = true) => py(`import steward\nprint(json.dumps(steward.turn_text(${JSON.stringify(SUP)}, ${JSON.stringify(d)}, record=${record ? 'True' : 'False'})))`);
  const lineOf = (text, id) => (String(text).split('\n').find((l) => l.includes(`(${id})`) && l.startsWith('- "')) || '');

  /* Reading the table. */
  {
    const d = world([N1, N2, NOBODY, SUP]);
    eq(py(`import steward_table as t\ntable = t.read(${JSON.stringify(d)})\nprint(json.dumps([t.by_new(table, ${JSON.stringify(SUP)}), t.by_new(table, ${JSON.stringify(PE)}), t.by_new(table, "nobody")]))`),
      [[N1, N2], [], []], 'byNew keeps only conversations on the supervisor\'s own list, and is empty for a supervisor without one');
  }

  /* The list marks them, and names each new one once with the other supervisors and their summaries. */
  {
    const d = world([N1, N2]);
    const first = turn(d);
    const second = turn(d);
    write(d, [N1, N2, N3], { manages: [N1, N2, T1, N3] });
    const third = turn(d);
    write(d, [N2, N3], { manages: [N1, N2, T1, N3] });
    const fourth = turn(d);
    const listed = turn(d, false);
    const note = (t) => String(t).split('\n').filter((l) => l.startsWith(JOINED) || /^- "(PE supervisor|Docs helper)"/.test(l));
    eq([lineOf(first, N1).includes('joined through New conversations'), lineOf(first, N2).includes('joined through New conversations'),
      lineOf(first, T1).includes('joined through New conversations'), note(first)],
    [true, true, false, [
      `${JOINED} "Engine export test" (${N1}, in /work/pe-engine); "Lunch menu" (${N2}). Check whether each belongs to one of the other `
        + 'supervisors below, as the supervisor skill\'s "Conversations that New conversations brought" says.',
      `- "PE supervisor" (${PE}): Parallel export: engine changes, export tests and benchmarks.`,
      `- "Docs helper" (${CODEX}): its plan has no summary`]],
    'the lines of conversations the switch added say so, and the first turn names them, with a folder where known, followed by '
      + 'each other supervisor and the summary of its plan');
    eq([note(second), note(third).slice(0, 1), lineOf(fourth, N1).includes('joined through New conversations'), note(fourth), note(listed)],
      [[], [`${JOINED} "Another new one" (${N3}). Check whether each belongs to one of the other supervisors below, as the supervisor `
        + 'skill\'s "Conversations that New conversations brought" says.'], false, [], []],
      'each conversation is named once: not on the next turn, a newer one alone when it joins, none once the user ticked it, '
        + 'and none in the list a tool asks for');
  }
  {
    const d = world([N1], { others: false });
    const text = String(turn(d));
    eq(text.split('\n').filter((l) => l.startsWith(JOINED)).map((l) => l.endsWith('No other supervisor is in the Supervisor panel, so it stays with you.')),
      [true], 'with no other supervisor, the note says the conversation stays with this one');
  }

  /* --transfer --auto. */
  const fromFile = (input) => {
    const f = path.join(tmp('route-input'), 'input.txt');
    fs.writeFileSync(f, input);
    return fs.openSync(f, 'r');
  };
  const relay = async (data, args, { input = '', answer } = {}) => {
    const dir = path.join(data, 'relay');
    const fd = fromFile(input);
    const kid = cp.spawn(python, ['-B', path.join(hooks, 'steward-relay.py'), ...args, data],
      { env: { ...env, CLAUDE_CODE_SESSION_ID: SUP }, stdio: [fd, 'pipe', 'pipe'] });
    fs.closeSync(fd);
    let out = '';
    kid.stdout.on('data', (x) => { out += x; });
    const asked = [];
    const timer = setInterval(() => {
      let found = [];
      try { found = fs.readdirSync(dir); } catch (_) { return; }
      for (const n of found) {
        const m = /^([0-9a-f-]{36})(\.v4)?\.json$/.exec(n);
        if (!m) continue;
        let req;
        try { req = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (_) { continue; }
        fs.unlinkSync(path.join(dir, n));
        asked.push(req);
        fs.writeFileSync(path.join(dir, m[1] + '.result.json'), JSON.stringify(answer ? answer(req) : { outcome: 'submitted' }));
      }
    }, 40);
    const code = await new Promise((r) => kid.on('close', r));
    clearInterval(timer);
    return { code, out: out.trim().split('\n'), asked };
  };
  {
    const d = world([N1, N2]);
    const answer = (req) => ({ outcome: 'submitted', results: req.ids.map((k) => ({ key: k, title: names[k], outcome: 'moved' })),
      targetLine: `"PE supervisor" (${PE}) leads them now; it was sent one notice listing them.` });
    const why = 'Its first message asks for an export test of the engine.';
    const moved = await relay(d, ['--transfer', PE, '--auto', N1], { input: `${why}\n`, answer });
    const r = moved.asked[0] || {};
    eq([moved.code, moved.out, moved.asked.length, r.action, r.to, r.ids, r.auto, r.text, r.saidAt],
      [0, [`Moved: "Engine export test" (${N1}).`, `"PE supervisor" (${PE}) leads them now; it was sent one notice listing them.`],
        1, 'transfer', PE, [N1], true, why, 0],
      '--transfer --auto writes one request for one conversation the switch added, with auto and the reason and no user message');
    const runs = await Promise.all([
      relay(d, ['--transfer', PE, '--auto', T1], { input: 'It looks like PE work.\n' }),
      relay(d, ['--transfer', PE, '--auto', N1, N2], { input: 'Both.\n' }),
      relay(d, ['--transfer', PE, '--auto', N1, '--said-at', '2026-01-15 09:30:00 UTC'], { input: 'x\n' }),
      relay(d, ['--transfer', PE, '--auto', N1], { input: '' }),
      relay(d, ['--transfer', NOBODY, '--auto', N1], { input: 'x\n' })]);
    eq(runs.map((x) => [x.code, x.out[0], x.asked.length]), [
      [1, `Not moved: "Ticked by the user" (${T1}): it did not join your list through New conversations, or the user ticked, unticked `
        + 'or moved it since; only the user\'s request moves it.', 0],
      [2, 'Not done: --auto moves one conversation, named on the command line, without --said-at; give the reason in a here-document.', 0],
      [2, 'Not done: --auto moves one conversation, named on the command line, without --said-at; give the reason in a here-document.', 0],
      [1, 'Not done: --auto needs the reason the conversation belongs to that supervisor, in a here-document.', 0],
      [1, `Not done: ${NOBODY} is not a supervisor; --auto moves a conversation only to a supervisor that already is one.`, 0]],
    '--auto refuses, before writing a request, a conversation the user ticked, more than one conversation, --said-at, '
      + 'a missing reason and a target that is no supervisor');
  }

  /* The skill section for each kind of supervisor. */
  {
    const { render } = require(path.join(root, 'shared', 'build', 'sync-shared.js'));
    const skill = (agent) => render(fs.readFileSync(path.join(shared, 'skills', 'supervisor', 'SKILL.md'), 'utf8'),
      fs.readFileSync(path.join(shared, agent, 'supervisor-skill.txt'), 'utf8'));
    eq(['claude', 'codex', 'opencode'].map((a) => { const s = skill(a); return [s.includes('## Conversations that New conversations brought'),
      s.includes('--transfer <target session id> --auto'), s.includes('when a conversation joins your list through New conversations')]; }),
    [[true, true, true], [true, false, true], [true, false, true]],
    'every supervisor skill has the section on conversations New conversations brought; only Claude Code\'s moves them itself');
  }
};
