// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * plan-row.py --awaits, which names what a waiting row waits for (`awaits`, AWAITS_ON in plan_common.py), with each
 * agent's plan_agent.py: writing both forms and reading them back in the core; where the conversation's title comes
 * from, and the refusal when there is none; the other refusals; what removes `awaits`; and the injected plan naming
 * the target and saying when the row another row waits for is closed or missing.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { readPlanAt } = require('../../src/workplan');

const SIDS = { claude: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', codex: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', opencode: 'ses_df3c28ab2ffe0TYFbXAnoBpqy6' };
const SOURCE = { claude: 'claude-code', codex: 'codex', opencode: 'opencode-plus' };
const OTHER = { claude: '11111111-2222-3333-4444-555555555555', codex: '11111111-2222-3333-4444-555555555555', opencode: 'ses_aaaabbbbccccddddeeeeffff00' };
const CC = '99999999-8888-7777-6666-555555555555';

module.exports = async ({ eq, note, tmp, root }) => {
  const shared = path.join(root, 'shared', 'plugin');
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the row command was not run'); return; }
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00');
  for (const agent of Object.keys(SIDS)) {
    const SID = SIDS[agent], key = (sid) => (agent === 'claude' ? sid : `${SOURCE[agent]}:${sid}`);
    const hooks = path.join(tmp(`awaits-hooks-${agent}`), 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
    fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
    const home = tmp(`awaits-home-${agent}`), claudeHome = tmp(`awaits-claude-${agent}`);
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', AGENT_WORK_PLAN_HOME: home, CLAUDE_CONFIG_DIR: claudeHome,
      OPENCODE_AGENT_PLUS_PLAN_TOOLS: 'shell' };
    const fresh = (name) => {
      const data = tmp(`awaits-${agent}-${name}`);
      const file = path.join(data, SID + '.json');
      fs.writeFileSync(file, JSON.stringify({ nodes: [
        { title: 'Build it', state: 'doing' },
        { title: 'Publish', state: 'todo', children: [{ title: 'Child', state: 'todo' }] },
        { title: 'Wait for review', state: 'todo' },
        { title: 'Wait for the other one', state: 'todo' },
      ] }, null, 2));
      return { data, file, read: () => JSON.parse(fs.readFileSync(file, 'utf8')), text: () => fs.readFileSync(file, 'utf8') };
    };
    const row = (p, ...args) => cp.spawnSync(python, ['-B', path.join(hooks, 'plan-row.py'), p.file, ...args], { encoding: 'utf8', env });
    const said = (r) => (r.stdout + r.stderr).trim();
    const at = (p, n) => p.read().nodes[n - 1];
    const attention = (items) => {
      fs.mkdirSync(path.join(home, 'attention'), { recursive: true });
      fs.writeFileSync(path.join(home, 'attention', 'w.json'), JSON.stringify({ at: Date.now(), items }));
    };

    /* ── Both forms, written and read back ── */
    {
      const p = fresh('forms');
      attention([{ sourceId: SOURCE[agent], sessionId: OTHER[agent], title: '  Review   the parser ' }]);
      const a = row(p, 'set', '2.1', 'waiting', '--awaits', '1');
      const s = row(p, 'set', '3', 'waiting', '--awaits', key(OTHER[agent]));
      const got = p.read();
      eq([a.status, said(a), got.nodes[1].children[0].waitingOn, got.nodes[1].children[0].awaits],
        [0, 'row 2.1: todo -> waiting, on other, awaits row 1 "Build it"', 'other', { row: '1' }],
        `${agent}: --awaits with a row number writes { row } and puts the row on other`);
      eq([s.status, got.nodes[2].waitingOn, got.nodes[2].awaits, /awaits "Review the parser" \(/.test(said(s)), /name it with/.test(said(s))],
        [0, 'session', { session: key(OTHER[agent]), title: 'Review the parser' }, true, false],
        `${agent}: --awaits with a key writes { session, title }, the title from the window that lists that conversation`);
      const back = readPlanAt(p.file, SID);
      eq([back.nodes[1].children[0].awaits, back.nodes[2].awaits && back.nodes[2].awaits.title],
        [{ kind: 'row', row: '1' }, 'Review the parser'], `${agent}: and the core reads both back`);
    }

    /* ── Where the title comes from, and when it is not known ── */
    {
      const p = fresh('titles');
      attention([]);
      fs.writeFileSync(path.join(p.data, OTHER[agent] + '.title.json'), JSON.stringify({ format: 1, title: 'Recorded beside it', by: 'user', at: Date.now() }));
      const ccData = path.join(claudeHome, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
      fs.mkdirSync(ccData, { recursive: true });
      fs.writeFileSync(path.join(ccData, CC + '.title.json'), JSON.stringify({ format: 1, title: 'A Claude Code one', by: 'self', at: Date.now() }));
      row(p, 'set', '3', 'waiting', '--awaits', key(OTHER[agent]));
      row(p, 'set', '4', 'waiting', '--awaits', `claude-code:${CC.toUpperCase()}`);
      eq([at(p, 3).awaits, at(p, 4).awaits], [{ session: key(OTHER[agent]), title: 'Recorded beside it' }, { session: CC, title: 'A Claude Code one' }],
        `${agent}: with no window listing it, the title comes from that conversation's title record: beside its plan, or in Claude Code Plus's data folder for a Claude Code key`);
      const p2 = fresh('unknown');
      const before = p2.text();
      const r = row(p2, 'set', '3', 'waiting', '--awaits', 'codex:abcdef-not-known');
      const titleWord = agent === 'codex' ? 'awaits_title' : '--awaits-title';
      eq([r.status, /could not be found/.test(said(r)), said(r).includes(`give its title with ${titleWord}`), p2.text() === before], [1, true, true, true],
        `${agent}: a conversation whose title cannot be found is refused with a request for ${titleWord}, and nothing is written`);
      const t = row(p2, 'set', '3', 'waiting', '--awaits', 'codex:abcdef-not-known', '--awaits-title', 'Given by hand');
      eq([t.status, at(p2, 3).awaits], [0, { session: 'codex:abcdef-not-known', title: 'Given by hand' }], `${agent}: and --awaits-title gives it`);
      const u = row(p2, 'set', '4', 'waiting', '--waiting-on', 'session');
      eq([u.status, 'awaits' in at(p2, 4), /name it with/.test(said(u))], [0, false, true],
        `${agent}: a row put on session without --awaits gets no awaits, and the command says how to add one`);
    }

    /* ── Refused, with the file untouched ── */
    {
      const p = fresh('refused');
      row(p, 'set', '3', 'waiting', '--awaits', '1');
      const before = p.text();
      const tries = [
        ['set', '2.1', 'waiting', '--awaits', '2.1'], ['set', '2.1', 'waiting', '--awaits', '2'], ['set', '3', '--awaits', '9'],
        ['set', '3', '--awaits', key(SID)], ['set', '3', '--awaits', 'not a key'], ['set', '3', '--waiting-on', 'build', '--awaits', '1'],
        ['set', '1', '--awaits', '2'], ['set', '3', '--awaits-title', 'x'], ['add', 'todo', 'New', '--awaits', '1'],
        ['set', '3', '--waiting-on', 'session', '--awaits', '1'],
      ];
      const got = tries.map((args) => row(p, ...args).status);
      eq([got, p.text() === before], [tries.map(() => 1), true],
        `${agent}: a row waiting for itself or a row above it, a row not in the plan, its own conversation, a value that is neither a key nor a row number, a --waiting-on that does not match, a row not waiting, and --awaits-title alone are refused, and the file is untouched`);
    }

    /* ── What drops it ── */
    {
      const p = fresh('drops');
      attention([{ sourceId: SOURCE[agent], sessionId: OTHER[agent], title: 'Other' }]);
      row(p, 'set', '2.1', 'waiting', '--awaits', '1');
      row(p, 'set', '3', 'waiting', '--awaits', key(OTHER[agent]));
      row(p, 'set', '4', 'waiting', '--awaits', key(OTHER[agent]));
      row(p, 'set', '2.1', '--note', 'still');
      row(p, 'set', '3', '--waiting-on', 'session');
      const kept = [p.read().nodes[1].children[0].awaits, at(p, 3).awaits];
      row(p, 'set', '2.1', 'doing');
      row(p, 'set', '3', '--waiting-on', 'build');
      row(p, 'set', '4', '--awaits', '');
      const n = p.read();
      eq([kept, 'awaits' in n.nodes[1].children[0], 'awaits' in n.nodes[2], n.nodes[2].waitingOn, 'awaits' in n.nodes[3], n.nodes[3].waitingOn],
        [[{ row: '1' }, { session: key(OTHER[agent]), title: 'Other' }], false, false, 'build', false, 'session'],
        `${agent}: a note or the same waitingOn keeps it; a change of state or of waitingOn drops it, and --awaits "" removes it`);
      const a = row(p, 'add', 'waiting', 'Added', '--under', '2', '--awaits', '3');
      eq([a.status, said(a), p.read().nodes[1].children[1].awaits], [0, 'row 2.2 added: waiting, on other, awaits row 3 "Wait for review"', { row: '3' }],
        `${agent}: add takes --awaits too`);
    }

    /* ── The injected plan ── */
    {
      const p = fresh('inject');
      const now = Date.now();
      fs.writeFileSync(p.file, JSON.stringify({ nodes: [
        { title: 'Build it', state: 'done', closed: iso(now - 600e3) },
        { title: 'Publish', state: 'waiting', waitingOn: 'other', awaits: { row: '1' }, since: iso(now - 7200e3) },
        { title: 'Wait for review', state: 'waiting', waitingOn: 'session', awaits: { session: key(OTHER[agent]), title: 'Review the parser' } },
        { title: 'Ghost', state: 'waiting', waitingOn: 'other', awaits: { row: '9' } },
        { title: 'Plain', state: 'waiting', waitingOn: 'build' },
        { title: 'Waits for an open row', state: 'waiting', waitingOn: 'other', awaits: { row: '5' } },
      ] }));
      let turn = 0;
      const inject = () => {
        const r = cp.spawnSync(python, ['-B', path.join(hooks, 'inject-work-plan.py'), p.data],
          { input: JSON.stringify({ session_id: SID, [agent === 'claude' ? 'prompt_id' : 'turn_id']: `t${++turn}`, hook_event_name: 'UserPromptSubmit' }), encoding: 'utf8', env });
        try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (_) { return `exit ${r.status}: ${r.stderr.slice(-300)}`; }
      };
      const first = inject(), second = inject();
      const lines = first.split('\n');
      const lineOf = (n) => lines.find((l) => new RegExp(`^~ ${n.replace('.', '\\.')}\\. `).test(l)) || '';
      eq([lineOf('2'), lineOf('3'), lineOf('4'), lineOf('5'), lineOf('6')],
        ['~ 2. Publish   [waiting on other for 2h · awaits row 1 "Build it"]',
          `~ 3. Wait for review   [waiting on session · awaits "Review the parser" (${key(OTHER[agent])})]`,
          '~ 4. Ghost   [waiting on other · awaits row 9]', '~ 5. Plain', '~ 6. Waits for an open row   [waiting on other · awaits row 5 "Plain"]'],
        `${agent}: each waiting row that names a target carries it in the injected plan; one that does not shows only its title`);
      const NOTE = 'Row 2 waits for row 1, which is done now; row 4 waits for row 9, which this plan does not have: carry on with them, or give each what it waits on now.';
      eq([first.includes(NOTE), /has not changed since it was last shown/.test(second), second.includes(NOTE), /row 6 waits/.test(first)], [true, true, true, false],
        `${agent}: the injected plan says when the row another row waits for is closed or missing, and says it again next turn while that holds; a row waiting for an open row is not mentioned`);
      const plan = p.read();
      plan.nodes[0].state = 'doing';
      delete plan.nodes[0].closed;
      fs.writeFileSync(p.file, JSON.stringify(plan));
      eq(/Row 2 waits for row 1/.test(inject()), false, `${agent}: once that row is open again the note goes`);
    }
  }
};
