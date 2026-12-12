// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The work plan plugin's shared Python (shared/plugin/hooks/) with each agent's plan_agent.py, laid out as each
 * extension ships them. Each name a shared hook imports from plan_path must exist for every agent. The self-tests run
 * with each agent's input shapes, the other hooks must answer in their agent's output shape, and each agent that ships
 * the skill has it rendered from the template with every block used.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const AGENTS = ['claude', 'codex', 'opencode'];
/* Hooks not every agent's part ships: file name -> the agents whose part has it. */
const ONLY = {};
/* A session id in each agent's format. */
const SIDS = { claude: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', codex: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  opencode: 'ses_df3c28ab2ffe0TYFbXAnoBpqy6' };

module.exports = async ({ ok, bad, eq, note, tmp, root }) => {
  const shared = path.join(root, 'shared', 'plugin');
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  const hooksOf = {};
  for (const agent of AGENTS) {
    const dir = path.join(tmp(`hooks-${agent}`), 'hooks');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(dir, f));
    fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(dir, 'plan_agent.py'));
    hooksOf[agent] = dir;
  }

  {
    const sync = require(path.join(root, 'shared', 'build', 'sync-shared.js'));
    for (const skill of ['maintain', 'retitle', 'messages', 'supervisor', 'skill-search']) {
      const template = fs.readFileSync(path.join(shared, 'skills', skill, 'SKILL.md'), 'utf8');
      for (const agent of AGENTS.filter((a) => fs.existsSync(path.join(shared, a, `${skill}-skill.txt`)))) {
        let out = '', err = '';
        try { out = sync.render(template, fs.readFileSync(path.join(shared, agent, `${skill}-skill.txt`), 'utf8')); } catch (e) { err = e.message; }
        eq([err, new RegExp(`^---\\nname: ${skill}\\ndescription: .+\\n`).test(out), /\{\{[\w-]+\}\}/.test(out)], ['', true, false],
          `the ${agent} ${skill} skill is made from the template, every block used and every line filled`);
      }
    }
  }

  /* The supervisor skill. Claude Code's version works through the relay and peek scripts and Claude Code's own tools;
     Codex's and OpenCode's name the six supervise tools instead, say what only a Claude Code supervisor can do, and say
     that a VS Code window with Claude Code Plus has to be open. Each keeps one description line, the same version and
     the same sections in the same order. */
  {
    const sync = require(path.join(root, 'shared', 'build', 'sync-shared.js'));
    const template = fs.readFileSync(path.join(shared, 'skills', 'supervisor', 'SKILL.md'), 'utf8');
    const made = {};
    for (const agent of AGENTS) {
      try { made[agent] = sync.render(template, fs.readFileSync(path.join(shared, agent, 'supervisor-skill.txt'), 'utf8')); } catch (e) { made[agent] = ''; }
    }
    const TOOLS = ['supervise_list', 'supervise_peek', 'supervise_relay', 'supervise_manage', 'supervise_take_lead', 'supervise_hand_over'];
    const CLAUDE_ONLY = ['steward-relay.py', 'steward-peek.py', 'SendMessage', 'CronCreate', 'run_in_background', '--resume', '--open',
      '--close', '--archive', '--transfer', '--draft', '--suggest-title'];
    const front = (s) => /^---\nname: supervisor\ndescription: ([^\n]+)\nversion: (\S+)\ntags: \[[^\]\n]*\]\n---\n/.exec(s) || [];
    const sections = (s) => s.split('\n').filter((l) => /^## /.test(l));
    /* The words that are not in `s`, which wraps its lines. */
    const missing = (s, words) => words.filter((w) => !s.replace(/\s+/g, ' ').includes(w));
    const relayed = ['--rename', '--said-at', '--suggest-title', '--close', '--confirmed', '--open', '--temp', '--resume', '--windows',
      '--take', '--drop', '--all', '--new', '--archive', '--take-lead', '--hand-over', '--transfer', '--draft'];
    eq([!!front(made.claude)[1], TOOLS.filter((t) => made.claude.includes(t)), missing(made.claude, ['steward-relay.py', 'steward-peek.py', 'SendMessage', 'CronCreate']),
      relayed.filter((o) => !new RegExp(`(^|[^\\w-])${o}(?![\\w-])`).test(made.claude)),
      missing(made.claude, ['Claude Code, Codex or OpenCode Agent Plus conversations', '`codex:` followed by its thread id', '(codex:', 'Codex Plus)',
        '`--close`, `--resume` and `--archive` take the key and work as they do for a Claude Code conversation', 'does not reach a Codex or OpenCode Agent Plus conversation', 'open?source=<source id>&session=<session id>']),
      made.claude.includes('source=opencode-plus&session')],
    [true, [], [], [], [], false],
    'Claude Code\'s supervisor skill works through steward-relay.py and steward-peek.py, names none of the supervise tools, still covers every '
      + 'relay option a supervisor runs, and treats Codex conversations as it treats OpenCode ones: the codex: key, the list line, --close, '
      + '--resume and --archive by key, no SendMessage, and the link by source id');
    for (const agent of ['codex', 'opencode']) {
      const s = made[agent];
      const [, description, version] = front(s);
      eq([!!description && description.length <= 1024, version === front(made.claude)[2], sections(s).join('|') === sections(made.claude).join('|'),
        missing(s, TOOLS), CLAUDE_ONLY.filter((w) => s.includes(w)), /`thread`/.test(s),
        missing(s, ['Only a Claude Code supervisor can', 'open a new conversation', 'archive conversations', 'move conversations to another supervisor',
          'suggested answer', 'at least one VS Code window with it open', 'no window took it', 'it is unclear whether it was done'])],
      [true, true, true, [], [], agent === 'codex', []],
      `the ${agent} supervisor skill has one description line, Claude Code's version and sections, names the six supervise tools`
        + `${agent === 'codex' ? ' with the thread argument' : ' with no id argument'} and none of Claude Code's scripts or tools, `
        + 'and says what only a Claude Code supervisor can do and that a window with Claude Code Plus has to be open');
    }
  }

  if (!python) { note('no Python 3.7 or later here: the shared hooks were not run'); return; }
  const run = (args, input, env) => cp.spawnSync(python, ['-B', ...args], { input, encoding: 'utf8', env: { ...process.env, ...env } });

  {
    const r = run(['-c', `
import ast, json, os, sys
hooks = sys.argv[1]
def defined(f):
    names = set()
    for n in ast.parse(open(f).read()).body:
        if isinstance(n, (ast.FunctionDef, ast.ClassDef)): names.add(n.name)
        elif isinstance(n, ast.Assign): names |= {t.id for t in n.targets if isinstance(t, ast.Name)}
        elif isinstance(n, (ast.Import, ast.ImportFrom)): names |= {(a.asname or a.name).split('.')[0] for a in n.names}
    return names
common = defined(os.path.join(hooks, 'plan_common.py'))
agents = {a: defined(os.path.join(sys.argv[2], a, 'plan_agent.py')) for a in json.loads(sys.argv[4])}
only = json.loads(sys.argv[3])
missing = {}
for f in sorted(os.listdir(hooks)):
    if not f.endswith('.py'): continue
    for n in ast.walk(ast.parse(open(os.path.join(hooks, f)).read())):
        if isinstance(n, ast.ImportFrom) and n.module in ('plan_path', 'plan_agent'):
            for a in n.names:
                if a.name == '*': continue
                lacking = [ag for ag, names in agents.items() if ag in only.get(f, agents) and a.name not in common and a.name not in names]
                if lacking: missing.setdefault(f, []).append('%s (%s)' % (a.name, ', '.join(lacking)))
print(json.dumps(missing))`, path.join(shared, 'hooks'), shared, JSON.stringify(ONLY), JSON.stringify(AGENTS)]);
    eq([r.status, r.status === 0 ? JSON.parse(r.stdout) : r.stderr.slice(-300)], [0, {}],
      'every name a shared hook imports is in plan_common.py or in every agent\'s plan_agent.py');
  }

  const imageTests = {};
  for (const agent of AGENTS) {
    for (const hook of ['changes.py', 'resume-work-plan.py', 'tell-time-zone.py', 'tell-reply-images.py', 'tell-message-from.py', 'tell-skill-search.py',
      'hook_runner.py']
      .filter((h) => !ONLY[h] || ONLY[h].includes(agent))) {
      const r = run([path.join(hooksOf[agent], hook), '--selftest'], '', { TZ: 'UTC' });
      if (hook === 'tell-reply-images.py') imageTests[agent] = r.stdout.split('\n');
      if (r.status === 0 && /all checks pass/.test(r.stdout)) ok(`${hook} passes its self-test with ${agent}'s input shapes`);
      else bad(`${hook} --selftest with ${agent}: ${(r.stdout + r.stderr).split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 3).join(' | ') || r.status}`);
    }
  }
  for (const agent of AGENTS) {
    const lines = imageTests[agent] || [];
    eq(['PASS with the setting on, in the panel, the first message is told', "PASS   naming the conversation's own folder"]
      .map((l) => lines.includes(l)), [true, true],
    `with ${agent}'s plan_agent.py the image note is said in the panel and names the conversation's own folder`);
  }

  /* OpenCode's folder: <OPENCODE_AGENT_PLUS_HOME, else ~/.opencode-agent-plus>/scratch/<session id>, and none for an id of another
     shape, such as one with ../ in it. */
  {
    const probe = `
import json, sys
sys.path.insert(0, sys.argv[1])
import plan_agent as A
print(json.dumps([A.scratch_dir({"session_id": s} if s is not None else {}) for s in json.loads(sys.argv[2])]))
`;
    const SES = SIDS.opencode;
    const ids = [SES, `${SES}/../x`, 'ses_../../x', SIDS.claude, '', null];
    const where = (env) => {
      const r = run(['-c', probe, hooksOf.opencode, JSON.stringify(ids)], '', env);
      try { return JSON.parse(r.stdout); } catch (_) { return r.stderr || r.stdout; }
    };
    const home = tmp('opencode-agent-plus-home');
    eq(where({ OPENCODE_AGENT_PLUS_HOME: home }), [path.join(home, 'scratch', SES), null, null, null, null, null],
      "opencode's scratch_dir is OPENCODE_AGENT_PLUS_HOME/scratch/<session id>, and none for an id not of OpenCode's shape");
    const user = tmp('opencode-user');
    eq(where({ OPENCODE_AGENT_PLUS_HOME: '', HOME: user, USERPROFILE: user })[0], path.join(user, '.opencode-agent-plus', 'scratch', SES),
      'and ~/.opencode-agent-plus/scratch/<session id> without OPENCODE_AGENT_PLUS_HOME');
  }

  for (const agent of AGENTS) {
    const SID = SIDS[agent];
    const fields = agent === 'claude'
      ? { turn: 'prompt_id', remind: { hook_event_name: 'PostToolBatch', tool_calls: [{ tool_name: 'Bash', tool_input: { command: 'echo a > b' } }] } }
      : { turn: 'turn_id', remind: { hook_event_name: 'PostToolUse', tool_name: agent === 'opencode' ? 'bash' : 'Bash', tool_input: { command: 'echo a > b' } } };
    const data = tmp(`data-${agent}`);
    const plan = path.join(data, SID + '.json');
    fs.writeFileSync(plan, JSON.stringify({ nodes: [{ title: 'A', state: 'todo' }] }));
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ remindMinCalls: 1 }));
    /* The user's message, then the reply the Stop hook reads it from. */
    const transcript = path.join(data, 't.jsonl');
    fs.writeFileSync(transcript, ({
      claude: [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'merge it' } }],
      codex: [{ timestamp: '2026-01-01T00:00:00Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage' } } }],
      opencode: [{ type: 'user_message', timestamp: '2026-01-01T00:00:00Z', text: 'merge it' }],
    })[agent]
      .map((l) => JSON.stringify(l)).join('\n') + '\n');
    const say = (hook, payload) => {
      const r = run([path.join(hooksOf[agent], hook), data], JSON.stringify({ session_id: SID, [fields.turn]: 't1', ...payload }));
      try { return r.status === 0 && r.stdout.trim() ? JSON.parse(r.stdout) : { status: r.status, err: r.stderr.slice(-200) }; } catch (e) { return { out: r.stdout }; }
    };
    const injected = say('inject-work-plan.py', { hook_event_name: 'UserPromptSubmit' });
    const reminded = say('remind-work-plan.py', fields.remind);
    const stopped = say('nudge-work-plan.py', { hook_event_name: 'Stop', transcript_path: transcript, last_assistant_message: 'Should I merge it?' });
    const said = (o) => (o.hookSpecificOutput ? o.hookSpecificOutput.additionalContext : o.reason) || '';
    eq([/work plan \(1 todo\)/.test(said(injected)), /no row of the work plan is `doing`/.test(said(reminded)),
      agent === 'codex' ? stopped.decision : stopped.hookSpecificOutput && stopped.hookSpecificOutput.hookEventName,
      /asking the user something/.test(said(stopped))],
    [true, true, agent === 'codex' ? 'block' : 'Stop', true],
    `with ${agent}'s inputs the plan is injected, the reminder speaks, and the Stop hook answers in ${agent}'s shape`);
    const NOTE = 'write it in the language you have been using with them, even though this note is in English.';
    const asks = (nodes) => {
      fs.writeFileSync(plan, JSON.stringify({ nodes }));
      return /asking the user something/.test(said(say('nudge-work-plan.py', { hook_event_name: 'Stop', transcript_path: transcript, last_assistant_message: 'Should I merge it?' })));
    };
    eq([said(stopped).endsWith(NOTE), asks([{ title: 'A', state: 'todo' }, { title: 'Pick', state: 'waiting', waitingOn: 'user', question: 'Main or hotfix?' }]),
      asks([{ title: 'A', state: 'todo', children: [{ title: 'Pick', state: 'discussing', waitingOn: 'user' }] }]),
      asks([{ title: 'A', state: 'todo' }, { title: 'Pick', state: 'done', waitingOn: 'user', question: 'Main or hotfix?' }]),
      asks([{ title: 'A', state: 'waiting', waitingOn: 'build' }])],
    [true, false, false, true, true],
    `${agent}: the Stop hook's note ends by asking for the user's language; a reply ending in a question gets no reminder while any row, at any depth, waits on the user, and gets one once that row is closed or waits on someone else`);

    /* No plan yet: the hook's one offer of a plan also ends by asking for the user's language. */
    const bare = tmp(`bare-${agent}`);
    fs.writeFileSync(path.join(bare, 'config.json'), JSON.stringify({ offerMinToolCalls: 1, offerMinTurns: 1 }));
    const worked = path.join(bare, 't.jsonl');
    fs.writeFileSync(worked, ({
      claude: [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'merge it' } },
        { type: 'assistant', timestamp: '2026-01-01T00:00:01Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }],
      codex: [{ timestamp: '2026-01-01T00:00:00Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage' } } },
        { timestamp: '2026-01-01T00:00:01Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"command":["ls"]}' } }],
      opencode: [{ type: 'user_message', timestamp: '2026-01-01T00:00:00Z', text: 'merge it' },
        { type: 'tool_call', timestamp: '2026-01-01T00:00:01Z', name: 'bash', input: { command: 'ls' } }],
    })[agent].map((l) => JSON.stringify(l)).join('\n') + '\n');
    const r = run([path.join(hooksOf[agent], 'nudge-work-plan.py'), bare],
      JSON.stringify({ session_id: SID, [fields.turn]: 't1', hook_event_name: 'Stop', transcript_path: worked, last_assistant_message: 'Done.' }));
    let offer = '';
    try { offer = said(JSON.parse(r.stdout)); } catch (_) { offer = r.stdout || r.stderr; }
    eq([/keeping no work plan/.test(offer), offer.endsWith(NOTE)], [true, true], `${agent}: the one offer of a plan ends by asking for the user's language too`);
    const ships = fs.existsSync(path.join(shared, agent, 'maintain-skill.txt'));
    eq([offer.includes('agent-work-plan:maintain'), /\.\.|  /.test(offer)], [ships, false],
      `${agent}: the offer names the maintain skill only where the agent's part ships it, and reads as whole sentences either way`);

    /* The walk for the offer stops early and gives the same result as a walk through the whole tail: at the turn's
       start when the turn has too few tool calls, otherwise as soon as enough user turns are counted. */
    {
      const [userLine, toolLine] = ({
        claude: [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'go on' } },
          { type: 'assistant', timestamp: '2026-01-01T00:00:01Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }],
        codex: [{ timestamp: '2026-01-01T00:00:00Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage' } } },
          { timestamp: '2026-01-01T00:00:01Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"command":["ls"]}' } }],
        opencode: [{ type: 'user_message', timestamp: '2026-01-01T00:00:00Z', text: 'go on' },
          { type: 'tool_call', timestamp: '2026-01-01T00:00:01Z', name: 'bash', input: { command: 'ls' } }],
      })[agent].map((l) => JSON.stringify(l));
      /* Each case lists the tool calls after each user message, oldest first. */
      const shapes = [[3, 3, 1], [0, 0, 0, 4], [2, 2, 2, 2, 2], [5], [1, 1], [0, 2, 0, 3], [4, 0, 0, 0, 0, 0, 0, 2]];
      const cases = shapes.map((turns) => turns.flatMap((n) => [userLine, ...Array(n).fill(toolLine)]));
      const probe = `
import importlib.util, json, os, sys
sys.path.insert(0, sys.argv[1])
spec = importlib.util.spec_from_file_location("nudge", os.path.join(sys.argv[1], "nudge-work-plan.py"))
N = importlib.util.module_from_spec(spec)
spec.loader.exec_module(N)

class Lines:
    def __init__(self, lines):
        self.all, self.read = lines, 0

    def lines(self, limit=0):
        for line in reversed(self.all):
            self.read += 1
            yield line

need_tools, need_turns = int(sys.argv[3]), int(sys.argv[4])
offered = lambda s: s[0] is not None and s[1] >= need_tools and s[3] >= need_turns
out = []
for lines in json.loads(sys.argv[2]):
    quick = Lines(lines)
    out.append([offered(N.turn_shape(Lines(lines))), offered(N.turn_shape(quick, enough=(need_tools, need_turns))), quick.read])
print(json.dumps(out))
`;
      const r = run(['-c', probe, hooksOf[agent], JSON.stringify(cases), '2', '3'], '');
      let got = [];
      try { got = JSON.parse(r.stdout); } catch (_) { got = r.stderr || r.stdout; }
      eq(Array.isArray(got) && got.map(([full, quick]) => full === quick), shapes.map(() => true),
        `${agent}: the offer's walk stops early and gives the same result as a walk through the whole tail`);
      eq(Array.isArray(got) && [got[0][2], got[4][2], got[2][2]], [2, 2, 9],
        `${agent}: with too few tool calls it stops at the turn's start, and otherwise once enough user turns are counted`);
    }
  }

  /* plan_agent.SESSION_ID has to stay narrow enough that no other file in the data directory passes for a plan. */
  {
    const probe = `
import json, sys
sys.path.insert(0, sys.argv[1])
import plan_common as C
ids = json.loads(sys.argv[2])
print(json.dumps([bool(C.SESSION_NAME.match(i)) for i in ids] + [bool(C.PLAN_NAME.match('client-time-zone.json'))]
                 + [C.plan_file({'session_id': ids[0]}, '/d') is not None]))
`;
    const UUID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61', SES = 'ses_df3c28ab2ffe0TYFbXAnoBpqy6';
    for (const agent of AGENTS) {
      const [own, other] = agent === 'opencode' ? [SES, UUID] : [UUID, SES];
      const r = run(['-c', probe, hooksOf[agent], JSON.stringify([own, other, 'client-time-zone'])]);
      let got = null;
      try { got = JSON.parse(r.stdout); } catch (_) { got = r.stderr || r.stdout; }
      eq(got, [true, false, false, false, true], agent === 'opencode'
        ? `${agent}'s plan_agent.py gives the session id shape: an OpenCode id names a plan, a UUID and the time-zone file do not`
        : `${agent}'s plan_agent.py gives the session id shape: a UUID names a plan, an OpenCode id and the time-zone file do not`);
    }
    const dir = path.join(tmp('hooks-ses'), 'hooks');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(hooksOf.codex)) fs.copyFileSync(path.join(hooksOf.codex, f), path.join(dir, f));
    const agentFile = path.join(dir, 'plan_agent.py');
    const text = fs.readFileSync(agentFile, 'utf8');
    fs.writeFileSync(agentFile, text.replace(/^SESSION_ID = .*$/m, 'SESSION_ID = r"ses_[0-9A-Za-z]{26}"'));
    const r = run(['-c', probe, dir, JSON.stringify([SES, UUID, 'client-time-zone'])]);
    let got = null;
    try { got = JSON.parse(r.stdout); } catch (_) { got = r.stderr || r.stdout; }
    eq(got, [true, false, false, false, true], 'an agent that gives ses_ ids as its shape has them name plans, and only them');
  }
};
