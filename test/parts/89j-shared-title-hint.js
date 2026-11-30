// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The injection's reminder about the conversation's title, run with each agent's plan_agent.py: on the first injection
 * after a compaction, and on the first that finds a new top-level row while the title record is a day old or missing;
 * once for each, within the injection's length; and never for a conversation a lead supervisor manages, whether the
 * supervisors' table or OpenCode Agent Plus's .steward.json says so.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const AGENTS = ['claude', 'codex'];
const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const LEAD = '11111111-0000-4000-8000-111111111111';
const HINT = /the retitle skill renames it/;

module.exports = async ({ eq, note, tmp, root }) => {
  const shared = path.join(root, 'shared', 'plugin');
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the title reminder was not run'); return; }
  const now = Date.now() / 1000;
  const iso = (sec) => new Date(sec * 1000).toISOString().replace(/\.\d+Z$/, '+00:00');
  for (const agent of AGENTS) {
    const hooks = path.join(tmp(`hint-hooks-${agent}`), 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
    /* Claude Code Plus ships the supervisor scripts beside the hooks; Codex Plus does not. */
    if (agent === 'claude') for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
    else fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
    const turn = agent === 'claude' ? 'prompt_id' : 'turn_id';
    let n = 0;
    const fresh = (name, nodes) => {
      const data = tmp(`hint-${agent}-${name}`);
      const file = path.join(data, SID + '.json');
      fs.writeFileSync(file, JSON.stringify({ nodes }));
      return { data, file, write: (p) => fs.writeFileSync(file, JSON.stringify({ nodes: p })), side: (s) => file.replace(/\.json$/, s) };
    };
    const inject = (p) => {
      const r = cp.spawnSync(python, ['-B', path.join(hooks, 'inject-work-plan.py'), p.data],
        { input: JSON.stringify({ session_id: SID, [turn]: `t${++n}`, hook_event_name: 'UserPromptSubmit' }), encoding: 'utf8',
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
      if (r.status !== 0) return `exit ${r.status}: ${r.stderr.slice(-300)}`;
      try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (_) { return r.stdout.trim() ? 'not JSON' : ''; }
    };
    const title = (p, hoursAgo) => fs.writeFileSync(p.side('.title.json'),
      JSON.stringify({ format: 1, title: 'Fix the build', by: 'self', at: (now - hoursAgo * 3600) * 1000, steward: '' }));
    const nodes = () => [{ title: 'Ship it', state: 'doing', note: 'Building' }, { title: 'Later', state: 'todo' }];

    {
      const p = fresh('compacted', nodes());
      const first = inject(p);
      fs.writeFileSync(p.side('.compacted'), iso(now));
      const after = inject(p);
      const next = inject(p);
      eq([HINT.test(first), HINT.test(after), HINT.test(next)], [false, true, false],
        `${agent}: the first injection after a compaction reminds the conversation of its title, and the one after it does not`);
      eq([/Rename only for a clear reason/.test(after), /sums up the whole work, not the latest step/.test(after),
        /A title the user set is not renamed; suggest a new one in your reply instead/.test(after)], [true, true, true],
      `${agent}: the reminder says to rename only for a clear reason, to sum up the work, and to suggest rather than rename a title the user set`);
    }
    {
      const p = fresh('top', nodes());
      inject(p);
      p.write(nodes().concat([{ title: 'Port the parser', state: 'todo' }]));
      const grown = inject(p);
      const same = inject(p);
      const q = fresh('child', nodes());
      inject(q);
      q.write([{ title: 'Ship it', state: 'doing', children: [{ title: 'Sign it', state: 'todo' }] }, { title: 'Later', state: 'todo' }]);
      const child = inject(q);
      eq([HINT.test(grown), HINT.test(same), HINT.test(child)], [true, false, false],
        `${agent}: a new top-level row with no title record reminds once; a new row under another does not`);
    }
    {
      const young = fresh('young', nodes());
      title(young, 2);
      inject(young);
      young.write(nodes().concat([{ title: 'Port the parser', state: 'todo' }]));
      const old = fresh('old', nodes());
      title(old, 30);
      inject(old);
      old.write(nodes().concat([{ title: 'Port the parser', state: 'todo' }]));
      eq([HINT.test(inject(young)), HINT.test(inject(old))], [false, true],
        `${agent}: a new top-level row reminds only when the title was set a day ago or more`);
    }
    {
      const big = [];
      for (let i = 0; i < 60; i++) big.push({ title: `Row ${i} ` + 'w'.repeat(150), state: i % 3 ? 'todo' : 'doing', note: 'v'.repeat(300) });
      const p = fresh('cap', big);
      inject(p);
      p.write(big.concat([{ title: 'One more', state: 'todo' }]));
      const text = inject(p);
      eq([text.length <= 6000, HINT.test(text)], [true, true], `${agent}: the reminder fits within the injection's 6000 characters`);
    }
    if (agent === 'claude') {
      const p = fresh('managed', nodes());
      fs.writeFileSync(path.join(p.data, 'stewards.json'), JSON.stringify({ version: 4,
        stewards: { [LEAD]: { manages: [SID], at: 1, title: 'Lead', names: { [SID]: 'Fix the build' } } },
        leads: { [SID]: { lead: LEAD, term: 1, at: 1, why: 'first' } } }));
      inject(p);
      fs.writeFileSync(p.side('.compacted'), iso(now));
      const after = inject(p);
      eq([/work plan/.test(after), HINT.test(after)], [true, false], 'claude: a conversation a supervisor manages is not reminded of its title');
    }
  }

  /* OpenCode Agent Plus has no supervisors' table beside its hooks; it keeps <session id>.steward.json beside the plan,
     naming the lead, or a null lead while only observers watch. */
  const hooks = path.join(tmp('hint-hooks-opencode'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  fs.copyFileSync(path.join(shared, 'opencode', 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
  const OSID = 'ses_df3c28ab2ffe0TYFbXAnoBpqy6';
  const rows = () => [{ title: 'Ship it', state: 'doing' }, { title: 'Later', state: 'todo' }];
  let turns = 0;
  const grows = (name, steward) => {
    const data = tmp(`hint-opencode-${name}`);
    const file = path.join(data, OSID + '.json');
    if (steward) fs.writeFileSync(file.replace(/\.json$/, '.steward.json'), JSON.stringify({ format: 1, stewards: [], ...steward }));
    const run = () => {
      const r = cp.spawnSync(python, ['-B', path.join(hooks, 'inject-work-plan.py'), data],
        { input: JSON.stringify({ session_id: OSID, turn_id: `o${++turns}`, hook_event_name: 'UserPromptSubmit' }), encoding: 'utf8',
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
      try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (_) { return `exit ${r.status}: ${(r.stderr || '').slice(-300)}`; }
    };
    fs.writeFileSync(file, JSON.stringify({ nodes: rows() }));
    run();
    fs.writeFileSync(file, JSON.stringify({ nodes: rows().concat([{ title: 'Port the parser', state: 'todo' }]) }));
    return run();
  };
  const led = grows('led', { lead: { sourceId: 'claude-code-plus', sessionId: LEAD, title: 'Lead', open: true } });
  const watched = grows('watched', { lead: null });
  const alone = grows('alone', null);
  eq([/work plan/.test(led), HINT.test(led), HINT.test(watched), HINT.test(alone)], [true, false, true, true],
    'opencode: a conversation whose .steward.json names a lead is not reminded of its title; one only observers watch, or none, is');
};
