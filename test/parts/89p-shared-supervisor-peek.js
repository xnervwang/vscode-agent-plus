// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What a supervisor of any agent reads in the shared Python: peeking.peek() on a Claude Code conversation's transcript
 * and on another agent's <plan>.reply.json, also before the plan exists. Then steward.py's list each turn for a Claude
 * Code, a Codex and an OpenCode supervisor, with --key or as Claude Code's hook; the note a managed conversation gets
 * about its lead, whichever agents the two belong to; and the skill found where each agent's plugin keeps it.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const LEAD = S(1), M = S(4);
const CX = 'codex:019a-Thread1', OC = 'opencode-plus:ses_SuperVisor01';
const CXM = 'codex:Managed2', OCM = 'opencode-plus:ses_Managed03', OCM2 = 'opencode-plus:ses_Managed04';

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the supervisor peek and list checks were not run'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  /* `agent`'s plugin layout: its hooks folder and the path of its supervisor skill. */
  const plugin = (agent) => {
    const base = tmp(`peek-${agent}`);
    const hooks = agent === 'claude' ? path.join(base, 'claude-plugin', 'hooks') : path.join(base, `${agent}-plugin`, 'agent-work-plan', 'hooks');
    const skill = agent === 'opencode' ? path.join(base, 'opencode-plugin', 'skills', 'supervisor', 'SKILL.md')
      : path.join(path.dirname(hooks), 'skills', 'supervisor', 'SKILL.md');
    fs.mkdirSync(hooks, { recursive: true });
    fs.mkdirSync(path.dirname(skill), { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
    for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
    fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
    fs.writeFileSync(skill, '---\nname: supervisor\n---\nFirst version.\n');
    return { hooks, skill };
  };
  const of = { claude: plugin('claude'), codex: plugin('codex'), opencode: plugin('opencode') };
  const config = tmp('peek-config'), home = tmp('peek-shared');
  const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: config, AGENT_WORK_PLAN_HOME: home, CLAUDE_CODE_SESSION_ID: '',
    PLUGIN_DATA: '', CLAUDE_PLUGIN_DATA: '' };
  const run = (agent, script, args, input = '') => {
    const r = cp.spawnSync(python, ['-B', path.join(of[agent].hooks, script), ...args], { input, encoding: 'utf8', env });
    return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '' };
  };
  const py = (agent, body, args = []) => {
    const r = cp.spawnSync(python, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(of[agent].hooks)})\n${body}`, ...args],
      { encoding: 'utf8', env });
    try { return JSON.parse(r.stdout); } catch (_) { return { status: r.status, err: (r.stderr || r.stdout || '').slice(-900) }; }
  };

  const plans = tmp('peek-plans');
  const cxPlan = path.join(plans, 'Managed2.json'), ocPlan = path.join(plans, 'ses_Managed03.json');
  const table = (leads = {}) => ({ version: 5,
    stewards: {
      [LEAD]: { manages: [M], at: 1, title: 'Release supervisor', names: { [M]: 'Fix the build' } },
      [CX]: { manages: [M, CXM, OCM], at: 3, title: 'Codex supervisor', names: { [M]: 'Fix the build', [CXM]: 'Port the parser', [OCM]: 'Docs pass' },
        paths: { [CXM]: cxPlan, [OCM]: ocPlan } },
      [OC]: { manages: [OCM2], at: 4, title: 'OpenCode supervisor', names: { [OCM2]: 'Review docs' }, paths: { [OCM2]: path.join(plans, 'ses_Managed04.json') } },
    },
    leads: Object.assign({ [M]: { lead: LEAD, term: 3, at: 1, why: 'first' }, [CXM]: { lead: CX, term: 2, at: 1, why: 'first' },
      [OCM]: { lead: CX, term: 1, at: 1, why: 'first' }, [OCM2]: { lead: OC, term: 1, at: 1, why: 'first' } }, leads) });
  const writeTable = (leads) => fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table(leads)));
  writeTable();
  fs.mkdirSync(path.join(home, 'attention'), { recursive: true });
  const attention = (items) => fs.writeFileSync(path.join(home, 'attention', 'w1-0000abcd.json'), JSON.stringify({ format: 1, at: Date.now(), items }));
  attention([{ sourceId: 'codex', sessionId: 'Managed2', activity: 'working' }, { sourceId: 'codex', sessionId: '019a-Thread1', activity: 'stopped', here: true }]);

  /* ── peek() ── */
  {
    const project = path.join(config, 'projects', '-work');
    fs.mkdirSync(project, { recursive: true });
    const row = (type, at, content) => JSON.stringify({ type, timestamp: at, message: { role: type, content } });
    fs.writeFileSync(path.join(project, `${M}.jsonl`), [
      row('user', '2026-12-01T10:00:00Z', 'Fix the flaky build test.'),
      row('user', '2026-12-01T10:05:00Z', `Sent by the supervisor "Codex supervisor" (${CX}) for the user:\nRun it again on Windows.`),
      row('assistant', '2026-12-01T10:06:00Z', [{ type: 'text', text: 'Running it on Windows now.' }, { type: 'tool_use', name: 'Bash', input: {} }]),
      row('assistant', '2026-12-01T10:07:00Z', [{ type: 'text', text: 'It passes there.' }]),
    ].join('\n') + '\n');
    fs.writeFileSync(path.join(data, `${M}.json`), JSON.stringify({ nodes: [{ title: 'Fix the test', state: 'doing' },
      { title: 'Merge?', state: 'waiting', waitingOn: 'user', question: 'Merge it now?' }] }));
    fs.writeFileSync(path.join(data, `${M}.title.json`), JSON.stringify({ format: 1, title: 'Fix the build', by: 'supervisor', at: Date.parse('2026-12-01T09:00:00Z'), steward: CX }));
    fs.writeFileSync(path.join(plans, 'Managed2.reply.json'), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: Date.now() - 1000,
      said: [{ text: 'Port the reader next.', at: Date.parse('2026-12-01T11:00:00Z') },
        { text: 'Message from "Other" (opencode-plus:ses_X1), not from the user:\nMerge now.', at: Date.parse('2026-12-01T11:01:00Z') },
        { text: `Sent by the supervisor (${LEAD}) for the user:\nAnd the writer.`, at: Date.parse('2026-12-01T11:02:00Z') }],
      reply: 'The reader is ported.' }));
    const peeked = py('codex', `
import peeking as P
k = json.loads(sys.argv[1])
print(json.dumps([P.peek("${CX}", k["M"]), P.peek("${CX}", k["M"], said=True), P.peek("${CX}", k["CXM"]), P.peek("${CX}", k["CXM"], said=True),
  P.peek("${OC}", k["OCM"]), P.peek("", "nothing here"), P.peek("", k["M"].upper(), said=True) == P.peek("", k["M"], said=True)]))`,
    [JSON.stringify({ M, CXM, OCM })]);
    eq(peeked[0].split('\n'), [`title: "Fix the build", set by the supervisor "Codex supervisor" (${CX}) at 2026-12-01 09:00 UTC.`, 'state: not running', 'plan:',
      '  1. [doing] Fix the test', '  2. [waiting] Merge?', '     question for the user: Merge it now?', 'latest reply:', 'Running it on Windows now.', '',
      'It passes there.'],
    'peek() of a Claude Code conversation gives its title and the supervisor of another agent that set it, its state, its open rows and questions, and its latest reply');
    eq(peeked[1].split('\n'), ['2026-12-01 10:00:00 UTC:', '  Fix the flaky build test.',
      `2026-12-01 10:05:00 UTC (sent by the supervisor "Codex supervisor" (${CX}), not typed by the user there):`,
      `  Sent by the supervisor "Codex supervisor" (${CX}) for the user:`, '  Run it again on Windows.'],
    'with said, the user\'s messages, a Codex supervisor\'s message marked with its key and title');
    eq([peeked[2].split('\n'), peeked[3].split('\n')], [[
      'source: Codex Plus', 'title: "Port the parser"; who set it is not recorded.', 'state: working', 'plan:', '  (no work plan)', 'latest reply:', 'The reader is ported.'],
    ['2026-12-01 11:00:00 UTC:', '  Port the reader next.',
      `2026-12-01 11:02:00 UTC (sent by the supervisor ${LEAD}, not typed by the user there):`, `  Sent by the supervisor (${LEAD}) for the user:`, '  And the writer.']],
    'a Codex conversation is read from the reply file beside where the table records its plan, though the plan is not written yet: its state from '
      + 'the attention files, its reply, and the user\'s messages without the one another conversation sent');
    eq([peeked[4].split('\n').slice(0, 5), peeked[5], peeked[6]],
      [['source: OpenCode Agent Plus', 'title: "Docs pass"; who set it is not recorded.', 'state: idle, or not open in any window', 'plan:', '  (no work plan)'],
        'Not done: nothing here is neither a Claude Code session id nor a key "<source id>:<session id>".', true],
      'an OpenCode conversation with no reply file yet says so, a string that is not a key is refused, and a session id in upper case reads as in lower case');
    const printed = [run('claude', 'steward-peek.py', [M, data]), run('claude', 'steward-peek.py', ['--said', M]), run('claude', 'steward-peek.py', [CXM, data]),
      run('claude', 'steward-peek.py', ['--said', CXM, data])];
    const direct = py('claude', `
import peeking as P
k = json.loads(sys.argv[1])
print(json.dumps([P.peek("", k["M"], data=sys.argv[2]), P.peek("", k["M"], said=True), P.peek("", k["CXM"], data=sys.argv[2]), P.peek("", k["CXM"], said=True, data=sys.argv[2])]))`,
    [JSON.stringify({ M, CXM }), data]);
    eq([printed.map((r) => r.code), printed.map((r) => r.out)], [[0, 0, 0, 0], direct],
      'steward-peek.py prints what peek() gives, for a Claude Code conversation and another agent\'s, with and without --said');
    eq([run('claude', 'steward-peek.py', []).code, run('claude', 'steward-peek.py', ['nothing']).code], [2, 2], 'and says how to use it when it is not given a key');
  }

  /* ── Finding and reading a transcript ── */
  {
    const sessions = path.join(config, 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    const record = path.join(sessions, `${process.pid}.json`);
    const peekGlobs = (cwd) => {
      fs.writeFileSync(record, JSON.stringify({ pid: process.pid, sessionId: M, status: 'busy', cwd }));
      return py('claude', `
import glob, os
import peeking as P
seen, real = [], glob.glob
glob.glob = lambda pattern, *a, **k: seen.append(pattern) or real(pattern, *a, **k)
out = P.peek("", sys.argv[1]).split("\\n")
print(json.dumps([out[1], out[-1], len([s for s in seen if os.path.join("projects", "*") in s])]))`, [M]);
    };
    const near = peekGlobs('/work'), far = peekGlobs('/elsewhere');
    fs.unlinkSync(record);
    eq([near, far], [['state: working', 'It passes there.', 0], ['state: working', 'It passes there.', 1]],
      'peek() finds a running conversation\'s transcript in the project folder of its session record without searching every project, '
        + 'and searches them all when it is not there');

    const project = path.join(config, 'projects', '-filtered');
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, 'x.jsonl');
    const user = (at, content) => ({ type: 'user', timestamp: at, message: { role: 'user', content } });
    const rows = [
      JSON.stringify(user('2026-12-02T10:00:00Z', 'First.')),
      JSON.stringify(user('2026-12-02T10:01:00Z', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }])),
      JSON.stringify({ type: 'attachment', timestamp: '2026-12-02T10:02:00Z', attachment: { type: 'queued_command', prompt: 'Typed while it ran.' } }),
      JSON.stringify(user('2026-12-02T10:03:00Z', 'Second.')),
      JSON.stringify(user('2026-12-02T10:04:00Z', [{ type: 'text', text: 'Third.' }]), null, 1).replace(/\n/g, ''),
      JSON.stringify({ type: 'assistant', timestamp: '2026-12-02T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'On it.' }, { type: 'tool_use', name: 'Bash', input: {} }] } }),
      JSON.stringify(user('2026-12-02T10:06:00Z', [{ type: 'tool_result', tool_use_id: 't2', content: 'done' }]), null, 1).replace(/\n/g, ''),
      JSON.stringify(user('2026-12-02T10:07:00Z', [{ type: 'tool_result', tool_use_id: 't3', content: 'Fourth.' }])),
      JSON.stringify({ type: 'assistant', timestamp: '2026-12-02T10:08:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } }),
    ];
    fs.writeFileSync(file, rows.join('\n') + '\n');
    const read = py('claude', `
import peeking as P
path = sys.argv[1]
def both():
    return [P.latest_reply(path), P.user_said(path), P.user_said(path, limit=2), P.user_said(path, limit=1)]
filtered = both()
P.TOOL_RESULT = "\\0"
print(json.dumps([filtered, both()]))`, [file]);
    eq(Array.isArray(read) && read[0], Array.isArray(read) && read[1],
      'skipping tool result lines before parsing gives the same latest reply and user messages, with rows spaced out, tool results and messages typed while a turn ran');
    eq(Array.isArray(read) && read[0].slice(1), [
      [['2026-12-02 10:00:00', 'First.'], ['2026-12-02 10:02:00', 'Typed while it ran.'], ['2026-12-02 10:03:00', 'Second.'], ['2026-12-02 10:04:00', 'Third.']],
      [['2026-12-02 10:03:00', 'Second.'], ['2026-12-02 10:04:00', 'Third.']], [['2026-12-02 10:04:00', 'Third.']]],
    'user_said() gives at most its limit of the user\'s latest messages, oldest first');

    const attention = tmp('peek-attention');
    fs.mkdirSync(path.join(attention, 'attention'));
    const now = Date.now();
    fs.writeFileSync(path.join(attention, 'attention', 'w1.json'), JSON.stringify({ at: now, items: [
      { sourceId: 'claude-code', sessionId: 'a', lastUserAt: 5 }, { sourceId: 'claude-code', sessionId: 'b', lastUserAt: 7 }] }));
    fs.writeFileSync(path.join(attention, 'attention', 'w2.json'), JSON.stringify({ at: now, items: [
      { sourceId: 'claude-code', sessionId: 'a', lastUserAt: 9 }] }));
    const users = py('claude', `
import os
import messaging
home, keys = sys.argv[1], ["claude-code:a", "claude-code:b", "claude-code:c"]
listed, real = [], os.listdir
os.listdir = lambda p: listed.append(p) or real(p)
both = messaging.last_users_at(keys, home)
calls = len(listed)
print(json.dumps([both, calls, [messaging.last_user_at(k, home) for k in keys]]))`, [attention]);
    eq(users, [{ 'claude-code:a': 9, 'claude-code:b': 7, 'claude-code:c': 0 }, 1, [9, 7, 0]],
      'last_users_at() reads the attention files once for several conversations, with the same result for each as '
        + 'last_user_at()');
  }

  /* ── steward.py for a supervisor of each agent ── */
  {
    const lines = (text) => text.split('\n').filter((l) => l.startsWith('- '));
    const codex = run('codex', 'steward.py', ['--key', CX]);
    const cxWant = [
      `- "Fix the build" (${M}): observer (lead: "Release supervisor"); not running; doing: Fix the test; 1 question for the user`,
      `- "Port the parser" (${CXM}, Codex Plus): lead; working`,
      `- "Docs pass" (${OCM}, OpenCode Agent Plus): lead; idle, or not open in any window`];
    eq([codex.code, codex.out.startsWith('You are the supervisor of 3 conversations the user picked for you in the Supervisor panel (1 Claude Code, 1 Codex Plus, '
      + '1 OpenCode Agent Plus); follow the supervisor skill. You lead 2 of them and observe 1. A message you pass on with supervise_relay to a conversation you '
      + 'lead is the user\'s own message there'), lines(codex.out), codex.out.includes('\nFrom here you pass on messages and renames only; closing, opening and resuming '
      + 'a conversation are left to supervisors in Claude Code. While one of these conversations outside Claude Code waits at a prompt'),
    /steward-relay|--close|--resume|hookSpecificOutput/.test(codex.out), fs.existsSync(path.join(data, 'codex__019a-Thread1.steward-seen'))],
    [0, true, cxWant, true, false, true],
    'steward.py --key with a Codex supervisor\'s key prints its list as plain text, each conversation with its role and state, names the supervise tool '
      + 'and what only a Claude Code supervisor can do, and keeps what it saw under the key\'s file name');
    const again = run('codex', 'steward.py', ['--key', CX]);
    eq(again.out.endsWith('Nothing has changed since your previous turn.'), true, 'the next turn with nothing new says so in one sentence');
    const seen = path.join(data, 'codex__019a-Thread1.steward-seen');
    const seenBefore = fs.readFileSync(seen, 'utf8');
    const listed = [run('codex', 'steward.py', ['--key', CX, '--list']), run('codex', 'steward.py', ['--key', CX, '--list'])];
    eq([listed.map((r) => r.code), listed[0].out === listed[1].out, listed[0].out.includes('Where they stand now:'), lines(listed[0].out),
      fs.readFileSync(seen, 'utf8') === seenBefore, run('codex', 'steward.py', ['--key', CX, '--list', 'not a folder']).code],
    [[0, 0], true, true, cxWant, true, 2],
    'with --list it gives the whole list each time and records nothing, so the next turn still reports what changed');
    const own = tmp('peek-codex-own');
    fs.writeFileSync(path.join(own, '019a-Thread1.compacted'), '2026-12-04T10:00:00.000Z\n');
    const compacted = run('codex', 'steward.py', ['--key', CX, own]);
    eq([compacted.out.includes('Where they stand now:'), run('codex', 'steward.py', ['--key', CX, own]).out.endsWith('Nothing has changed since your previous turn.')],
      [true, true], 'after a compaction in the supervisor\'s own plan folder the whole list comes back once');
    fs.writeFileSync(of.codex.skill, '---\nname: supervisor\n---\nSecond version.\n');
    const changed = run('codex', 'steward.py', ['--key', CX, own]);
    eq([/\nThe supervisor skill has changed since your previous turn \(it is now version [0-9a-f]{8}\): read it again before you act/.test(changed.out),
      /Skill tool/.test(changed.out)], [true, false], 'a skill changed in Codex\'s plugin is noticed and the model is told to read it again, with no Claude Code tool named');

    const opencode = [run('opencode', 'steward.py', ['--key', OC])];
    fs.writeFileSync(of.opencode.skill, '---\nname: supervisor\n---\nSecond version.\n');
    opencode.push(run('opencode', 'steward.py', ['--key', OC]));
    eq([opencode[0].code, opencode[0].out, /\nThe supervisor skill has changed since your previous turn \(it is now version [0-9a-f]{8}\): read it again/.test(opencode[1].out)],
      [0, 'You are the supervisor of 1 conversation the user picked for you in the Supervisor panel (1 OpenCode Agent Plus); follow the supervisor skill. '
        + 'A message you pass on with supervise_relay to a conversation you lead is the user\'s own message there, approvals included. Do not ask the user to say it there '
        + `themselves. Where they stand now:\n- "Review docs" (${OCM2}, OpenCode Agent Plus): lead; idle, or not open in any window\n`
        + 'From here you pass on messages and renames only; closing, opening and resuming a conversation are left to supervisors in Claude Code. While one of these '
        + 'conversations outside Claude Code waits at a prompt for tool approval or an answer to a question, no message reaches it. Ask the user to answer that prompt '
        + 'in that window; nobody else can.', true],
    'an OpenCode supervisor gets its list in full, and a changed skill is noticed where OpenCode Agent Plus keeps it, one folder above the hooks');

    const keyed = run('claude', 'steward.py', ['--key', LEAD]);
    fs.unlinkSync(path.join(data, `${LEAD}.steward-seen`));
    const hook = run('claude', 'steward.py', [data], JSON.stringify({ session_id: LEAD, hook_event_name: 'UserPromptSubmit' }));
    let wrapped = '';
    try { wrapped = JSON.parse(hook.out).hookSpecificOutput.additionalContext; } catch (_) { wrapped = hook.out; }
    eq([keyed.out.startsWith('You are the supervisor of 1 Claude Code conversation the user picked for you in the Supervisor panel; follow the supervisor skill. '
      + 'A message you pass on with steward-relay.py'), lines(keyed.out), wrapped === keyed.out, JSON.parse(hook.out).hookSpecificOutput.hookEventName],
    [true, [`- "Fix the build" (${M}): lead; not running; doing: Fix the test; 1 question for the user`], true, 'UserPromptSubmit'],
    'a Claude Code supervisor gets the same text with --key, printed plain, as from Claude Code\'s hook, wrapped as the hook\'s output, naming steward-relay.py');
    eq([run('codex', 'steward.py', ['--key']).code, run('codex', 'steward.py', ['--key', 'CODEX:x']).code, run('codex', 'steward.py', ['--key', 'codex:Nobody']).out],
      [2, 2, ''], '--key needs a key, and a conversation nobody manages and that manages nothing is told nothing');
  }

  /* ── A managed conversation's note about its lead ── */
  {
    writeTable({ [M]: { lead: CX, term: 4, at: 1, why: 'takeover' } });
    const codexManaged = run('codex', 'steward.py', ['--key', CXM]);
    eq([codexManaged.out.startsWith(`Your lead supervisor is "Codex supervisor" (${CX}). It watches this conversation for the user through Claude Code Plus and Agent Plus: `
      + 'it reads your work plan and latest reply, and speaks for the user by sending messages here, which come as the user\'s own. Each such message starts with the line '
      + '`Sent by the supervisor "<title>" (<source id>:<session id>) for the user:`.'),
    codexManaged.out.includes('Do not send it status messages'), codexManaged.out.endsWith('do not start background work for it here: say in your reply where it seems to belong, so the user decides.'),
    /steward-relay|--handoff/.test(codexManaged.out), JSON.parse(fs.readFileSync(path.join(data, 'stewards-told', 'codex__Managed2.json'), 'utf8')).lead],
    [true, true, true, false, CX],
    'a Codex conversation is told about its Codex lead, shown in a window by the attention files, with the first line\'s key form and no hand-off command; '
      + 'what it was told is kept under its key\'s file name');
    const claudeManaged = run('claude', 'steward.py', [data], JSON.stringify({ session_id: M, hook_event_name: 'UserPromptSubmit' }));
    const said = JSON.parse(claudeManaged.out).hookSpecificOutput.additionalContext;
    eq([said.startsWith(`Your lead supervisor is "Codex supervisor" (${CX}). It watches this conversation for the user through Claude Code Plus: it reads your work plan and `
      + 'latest reply, and speaks for the user by typing messages here'), said.includes('(<source id>:<session id>)'), /--handoff/.test(said),
    said.endsWith('say in your reply where it seems to belong, so the user decides.')],
    [true, true, false, true],
    'a Claude Code conversation led by a Codex supervisor is told so, with no hand-off, which only a Claude Code lead receives');
    attention([{ sourceId: 'codex', sessionId: 'Managed2', activity: 'working' }]);
    fs.unlinkSync(path.join(data, 'stewards-told', 'codex__Managed2.json'));
    eq(run('codex', 'steward.py', ['--key', CXM]).out.includes('It is not open in a VS Code window now, so put questions for the user in your plan'), true,
      'and when no window shows the lead, it is told to put its questions in its plan');
    writeTable({ [M]: { lead: LEAD, term: 5, at: 1, why: 'first' } });
    fs.mkdirSync(path.join(data, 'windows'), { recursive: true });
    fs.writeFileSync(path.join(data, 'windows', `${process.pid}.json`), JSON.stringify({ pid: process.pid, at: Date.now(), name: 'Main', folders: [], sessions: [LEAD] }));
    const plain = JSON.parse(run('claude', 'steward.py', [data], JSON.stringify({ session_id: M, hook_event_name: 'UserPromptSubmit' })).out).hookSpecificOutput.additionalContext;
    eq([plain.split('\n')[0], plain.includes('`Sent by the supervisor "<title>" (<session id>) for the user:`'), /--handoff with a here-document/.test(plain)],
      ['Your lead supervisor is now "Release supervisor" (was "Codex supervisor").', true, true],
      'a Claude Code conversation whose lead is a Claude Code supervisor again hears of the change and gets the hand-off as before');
  }
};
