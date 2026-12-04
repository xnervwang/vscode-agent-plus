// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Supervisors and the conversations they look after across Claude Code, Codex and OpenCode (docs/protocol.md,
 * "Supervisors in any agent"), in five pairings: a Codex supervisor with a Claude Code and with an OpenCode
 * conversation, an OpenCode supervisor with a Codex and with a Claude Code conversation, and a Claude Code supervisor
 * with a Codex conversation. Three stand-ins are registered as the three agents' extensions register, each listing
 * 'supervise' and keeping a record of its conversations' supervise_* tool calls, which its madeRequest looks up field
 * by field. The shared Python runs as each agent's plugin carries it (shared/plugin/hooks/supervising.py, peeking.py),
 * and the test plays the Claude Code Plus window, which is not in this repository: it takes each request from the relay
 * folder, asks the supervisor's agent through confirmRequest() when the caller is not a Claude Code conversation (a
 * Claude Code caller's transcript check is not modelled here), and sends notices and passed-on messages with deliver().
 *
 * For each pairing: a notice reaches the supervisor's agent alone, a message passed on is confirmed and a forged one is
 * not, peek() reads the conversation's latest reply, and a change of the supervisor's list is taken.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
/* Codex names a thread by a UUID, so a Codex key holds one, as a Claude Code key does on its own. */
const CX = 'codex:0199d000-1111-7222-8333-444455556666', OC = 'opencode-plus:ses_SupervisorOpen1', CC = S(1);
const CC1 = S(4), OC1 = 'opencode-plus:ses_LookedAfter01', CX1 = 'codex:0199e000-1111-7222-8333-444455556666', CC2 = S(5);
const CX2 = 'codex:0199f000-1111-7222-8333-444455556666';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TITLES = { [CX]: 'Codex supervisor', [OC]: 'OpenCode supervisor', [CC]: 'Claude Code supervisor' };
/* One pairing each: the supervisor, the conversation, its title, and another conversation the same supervisor leads. */
const CELLS = [
  { name: 'Codex supervisor of a Claude Code conversation', sup: CX, key: CC1, title: 'Fix the build', other: OC1 },
  { name: 'Codex supervisor of an OpenCode conversation', sup: CX, key: OC1, title: 'Docs pass', other: CC1 },
  { name: 'OpenCode supervisor of a Codex conversation', sup: OC, key: CX1, title: 'Port the parser', other: CC2 },
  { name: 'OpenCode supervisor of a Claude Code conversation', sup: OC, key: CC2, title: 'Review the tests', other: CX1 },
  { name: 'Claude Code supervisor of a Codex conversation', sup: CC, key: CX2, title: 'Port the writer', other: '' },
];
const REPLIES = { [CC1]: 'The build is green again.', [OC1]: 'The docs pass is done.', [CX1]: 'The parser is ported.',
  [CC2]: 'Two tests were flaky; both are fixed.', [CX2]: 'The writer is half done.' };

/* The tool for each kind, its parameters besides text, and the defaults of those a call may leave out
   (docs/protocol.md, "Supervisor request kinds"). */
const TOOLS = { relay: 'supervise_relay', manage: 'supervise_manage', 'take-lead': 'supervise_take_lead', 'hand-over': 'supervise_hand_over' };
const NAMES = { relay: ['to', 'action', 'asked'], manage: ['op', 'key', 'value'], 'take-lead': ['key', 'ask'], 'hand-over': ['key'] };
const DEFAULTS = { relay: { action: 'send', asked: false }, manage: { key: '', value: '' }, 'take-lead': { ask: false }, 'hand-over': {} };
const NO_TEXT = ['manage', 'take-lead'];
const FIVE_MINUTES = 5 * 60e3;
/* The kind of each action a request names. */
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };
const NO_RECORD = 'the supervisor\'s agent has no record of that call.';

const split = (key) => { const i = key.indexOf(':'); return i < 0 ? ['claude-code', key] : [key.slice(0, i), key.slice(i + 1)]; };
const plugin = (key) => ({ 'claude-code': 'claude', codex: 'codex', 'opencode-plus': 'opencode' })[split(key)[0]];

/*
 * A stand-in for one agent's extension: what deliver() typed into each of its conversations, and the supervise_* tool
 * calls they made. madeRequest finds a call of the kind's tool by that conversation, made by the same means, before the
 * request and no earlier than 5 minutes before it, whose text and every other parameter, defaults filled in, equal the
 * request's; a request with a field that is not one of the tool's parameters matches nothing.
 */
const agent = (id, label, sessions) => {
  const calls = [], typed = [], asked = [];
  const via = id === 'claude-code' ? 'command' : 'tool';
  const matches = (c, sid, kind, text, d) => c.sessionId === sid && c.tool === TOOLS[kind] && c.via === d.via && c.at < d.at && c.at >= d.at - FIVE_MINUTES
    && (NO_TEXT.includes(kind) ? '' : c.params.text) === text
    && NAMES[kind].every((n) => (n in c.params ? c.params[n] : DEFAULTS[kind][n]) === d[n]);
  const source = { protocol: 1, id, label, features: ['messages', 'supervise'], messaging: { generic: true, channels: [] },
    listConversations: async () => sessions.map((sessionId) => ({ sessionId, title: sessionId, state: 'idle', activity: 'stopped', running: true,
      lastActiveAt: Date.now(), cwd: '/' })),
    canDeliver: (sid) => sessions.includes(sid),
    deliverAnswer: async (sid, text) => { typed.push([sid, text]); return { outcome: 'submitted' }; },
    madeRequest: async (sid, kind, text, d) => {
      asked.push([sid, kind]);
      if (!TOOLS[kind] || !d || typeof d.at !== 'number') return false;
      if (Object.keys(d).filter((k) => k !== 'at' && k !== 'via').sort().join() !== NAMES[kind].slice().sort().join()) return false;
      return calls.some((c) => matches(c, sid, kind, text, d));
    } };
  /* What the agent records when its conversation `sid` calls `tool` with `params`, `ago` milliseconds back. */
  const called = (sid, tool, params, ago = 1000) => { calls.push({ sessionId: sid, tool, params, at: Date.now() - ago, via }); };
  return { source, typed, asked, called, forget: () => { calls.length = 0; } };
};

module.exports = async ({ eq, note, tmp, root, wait }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the supervisors across agents were not run'); return; }
  const line = require(path.join(root, 'src', 'supervisor-line.js'));
  const shared = path.join(root, 'shared', 'plugin');
  const hooksOf = {};
  for (const name of ['claude', 'codex', 'opencode']) {
    const dir = path.join(tmp(`cross-${name}`), 'hooks');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(dir, f));
    /* Every agent's plugin has the table reader its supervisor tools need, and its own plan_agent.py. */
    for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(dir, f));
    fs.copyFileSync(path.join(shared, name, 'plan_agent.py'), path.join(dir, 'plan_agent.py'));
    hooksOf[name] = dir;
  }

  /* Claude Code Plus's data folder, with the table it writes: each supervisor leads the conversations of its pairings. */
  const config = tmp('cross-config');
  const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  const relayDir = path.join(data, 'relay');
  fs.mkdirSync(data, { recursive: true });
  const plans = tmp('cross-plans');
  const planOf = (key) => path.join(plans, `${split(key)[1]}.json`);
  const table = { version: 5, stewards: {}, leads: {}, tickets: {} };
  CELLS.forEach((c, i) => {
    const e = table.stewards[c.sup] || (table.stewards[c.sup] = { manages: [], at: i + 1, title: TITLES[c.sup], names: {}, paths: {} });
    e.manages.push(c.key);
    e.names[c.key] = c.title;
    if (c.key.includes(':')) e.paths[c.key] = planOf(c.key);
    table.leads[c.key] = { lead: c.sup, term: 1, at: 1, why: 'first' };
  });
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table));
  /* What each conversation last said: a Claude Code conversation in its transcript, another agent's in the reply file
     beside where its plan would be, the plan not written yet. */
  const project = path.join(config, 'projects', '-work');
  fs.mkdirSync(project, { recursive: true });
  for (const c of CELLS) {
    if (!c.key.includes(':')) {
      fs.writeFileSync(path.join(project, `${c.key}.jsonl`), [
        { type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: `${c.title}, please.` } },
        { type: 'assistant', timestamp: '2026-12-01T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text: REPLIES[c.key] }] } },
      ].map((r) => JSON.stringify(r)).join('\n') + '\n');
    } else {
      fs.writeFileSync(planOf(c.key).replace(/\.json$/, '.reply.json'), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: Date.now() - 60000,
        said: [{ text: `${c.title}, please.`, at: Date.now() - 60000 }], reply: REPLIES[c.key] }));
    }
  }

  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25 } });
  const sessionsOf = (id) => [...new Set([CX, OC, CC, ...CELLS.map((c) => c.key)].filter((k) => split(k)[0] === id).map((k) => split(k)[1]))];
  const agents = { 'claude-code': agent('claude-code', 'Claude Code', sessionsOf('claude-code')), codex: agent('codex', 'Codex', sessionsOf('codex')),
    'opencode-plus': agent('opencode-plus', 'OpenCode Agent Plus', sessionsOf('opencode-plus')) };
  for (const a of Object.values(agents)) b.api.registerSource(a.source);
  await wait(150);
  const typedCount = () => Object.fromEntries(Object.entries(agents).map(([id, a]) => [id, a.typed.length]));

  /*
   * Claude Code Plus's window, played here: it takes each <id>.v4.json by renaming it, checks a caller with a bare id by
   * its transcript (taken as confirmed here) and any other through confirmRequest(), with call's text and the rest of
   * call beside the request's at and via, and answers in <id>.result.json. A send it confirmed to another agent's
   * conversation goes through deliver() after the supervisor's first line.
   */
  const taker = { on: true, busy: false, seen: [], checked: [] };
  const carry = async (r) => {
    const kind = KIND[r.action];
    let how = 'transcript', yes = true;
    if (!(typeof r.caller === 'string' && UUID.test(r.caller))) {
      const [sourceId, sessionId] = split(String(r.caller || ''));
      const { tool, text, ...rest } = r.call || {};
      how = 'confirmRequest';
      yes = await b.api.confirmRequest(sourceId, sessionId, kind, text, Object.assign(rest, { at: r.at, via: r.via }));
    }
    taker.checked.push({ action: r.action, how, yes });
    if (!yes) return { outcome: 'refused', reason: NO_RECORD };
    if (r.action === 'send' && r.to.includes(':')) {
      const [sourceId, sessionId] = split(r.to);
      const got = await b.api.deliver({ sourceId, sessionId, text: `${line.firstLine({ title: TITLES[r.caller], key: r.caller })}\n${r.text}` });
      return { outcome: got.outcome, reason: got.reason };
    }
    return { outcome: 'submitted', reason: r.action === 'take' ? 'Ticked.' : r.action === 'all' ? 'Turned on.' : '' };
  };
  const pump = async () => {
    if (!taker.on || taker.busy) return;
    taker.busy = true;
    try {
      let names = [];
      try { names = fs.readdirSync(relayDir); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        const held = path.join(relayDir, `${m[1]}.taken-${process.pid}`);
        try { fs.renameSync(path.join(relayDir, n), held); } catch (_) { continue; }
        let r = null;
        try { r = JSON.parse(fs.readFileSync(held, 'utf8')); } catch (_) { /* answered as unreadable */ }
        taker.seen.push(r);
        const answer = r ? await carry(r) : { outcome: 'refused', reason: 'the request could not be read.' };
        const out = path.join(relayDir, `${m[1]}.result.json`);
        fs.writeFileSync(`${out}.tmp`, JSON.stringify(answer));
        fs.renameSync(`${out}.tmp`, out);
        fs.unlinkSync(held);
      }
    } finally { taker.busy = false; }
  };
  const timer = setInterval(() => { pump().catch(() => {}); }, 30);

  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: config, AGENT_WORK_PLAN_HOME: b.home };
  /* The shared Python in `name`'s plugin, run without holding up the window played above. */
  const pyLater = (name, code, args = []) => new Promise((resolve) => {
    const c = cp.spawn(python, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(hooksOf[name])})\n${code}`, ...args], { env });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (status) => { try { resolve(JSON.parse(out)); } catch (_) { resolve({ status, err: (err || out).slice(-900) }); } });
  });
  /* Runs each [kind, args, keywords] through its request function in the supervisor's plugin, one after another. */
  const REQUESTS = `
import supervising as S
FN = {"relay": S.request_relay, "manage": S.request_manage, "take-lead": S.request_take_lead, "hand-over": S.request_hand_over}
out = []
for kind, args, kw in json.loads(sys.argv[1]):
    got = FN[kind](*args, **kw)
    out.append({"outcome": got.get("outcome"), "reason": got.get("reason"), "said": S.describe(got, kind), "ok": S.succeeded(got, kind)})
print(json.dumps(out))`;
  const ask = async (sup, steps) => {
    const from = taker.seen.length, checkedFrom = taker.checked.length;
    const got = await pyLater(plugin(sup), REQUESTS, [JSON.stringify(steps)]);
    return { got, seen: taker.seen.slice(from), checked: taker.checked.slice(checkedFrom) };
  };
  const leftover = () => { try { return fs.readdirSync(relayDir).filter((n) => !/\.tmp$/.test(n)); } catch (_) { return []; } };

  try {
    /* ── Notices: Claude Code Plus's deliver() to a supervisor outside Claude Code ── */
    for (const c of CELLS.filter((x) => x.sup !== CC)) {
      const [sourceId, sessionId] = split(c.sup);
      const before = typedCount();
      const text = `Supervisor notice from Claude Code Plus, not a message from the user: "${c.title}" is waiting for you.`;
      const got = await b.api.deliver({ sourceId, sessionId, text });
      const after = typedCount();
      eq([got.outcome, agents[sourceId].typed.slice(before[sourceId]), Object.keys(agents).filter((id) => id !== sourceId).every((id) => after[id] === before[id])],
        ['submitted', [[sessionId, text]], true],
        `${c.name}: Claude Code Plus's notice goes through deliver() to the supervisor's own agent, word for word, and no other agent's extension is typed anything`);
    }

    /* ── Passing a message on, and forged requests ── */
    for (const c of CELLS.filter((x) => x.sup !== CC)) {
      const [sourceId, sessionId] = split(c.sup);
      const sup = agents[sourceId];
      const [keySource, keySession] = split(c.key);
      const asText = 'Run the tests.';
      sup.forget();
      const none = await ask(c.sup, [['relay', [c.sup, c.key, asText], { via: 'tool' }]]);
      sup.called(sessionId, 'supervise_relay', { text: asText, to: c.key });
      sup.called(sessionId, 'supervise_relay', { text: 'Old words.', to: c.key }, FIVE_MINUTES + 5000);
      const before = typedCount();
      const asked = sup.asked.length;
      const run = await ask(c.sup, [
        ['relay', [c.sup, c.key, asText], { via: 'tool' }],
        ['relay', [c.sup, c.key, 'Run the tests!'], { via: 'tool' }],
        ['relay', [c.sup, c.other, asText], { via: 'tool' }],
        ['relay', [c.sup, c.key, 'Old words.'], { via: 'tool' }],
      ]);
      const after = typedCount();
      const sent = run.got[0] || {};
      const other = c.key.includes(':');
      eq([sent.outcome, sent.said, sent.ok, run.seen[0] && [run.seen[0].caller, run.seen[0].steward, run.seen[0].via, run.seen[0].call, run.seen[0].to], run.checked[0],
        sup.asked.slice(asked)[0]],
      ['submitted', other ? 'Sent: it reached the conversation as the user\'s message.' : 'Sent: it was typed into the conversation\'s message input and sent as the user\'s message.', true,
        [c.sup, c.sup, 'tool', { tool: 'supervise_relay', text: asText, to: c.key, action: 'send', asked: false }, c.key],
        { action: 'send', how: 'confirmRequest', yes: true }, [sessionId, 'relay']],
      `${c.name}: request_relay names the supervisor's key as caller with via tool and the call as the tool got it; the window confirms it with the supervisor's agent through confirmRequest() and its answer comes back to the function`);
      if (other) {
        const typed = agents[keySource].typed.slice(before[keySource]);
        eq([typed, line.senderOf(typed[0] && typed[0][1])],
          [[[keySession, `Sent by the supervisor "${TITLES[c.sup]}" (${c.sup}) for the user:\n${asText}`]], { key: c.sup, title: TITLES[c.sup], sourceId, sessionId }],
          `${c.name}: the message passed on reaches the conversation through deliver(), its first line naming the supervisor by its ${sourceId} key`);
      }
      const forged = [none.got[0]].concat(run.got.slice(1)).map((r) => r && [r.outcome, r.reason, r.ok]);
      const checks = [none.checked[0]].concat(run.checked.slice(1));
      eq([forged, checks, Object.keys(agents).filter((id) => id !== keySource).every((id) => after[id] === before[id]),
        agents[keySource].typed.length - before[keySource]],
      [Array(4).fill(['refused', NO_RECORD, false]), Array(4).fill({ action: 'send', how: 'confirmRequest', yes: false }), true, other ? 1 : 0],
      `${c.name}: a request with no such call in the record, with a text one character off, to another conversation, or of a call more than 5 minutes old is not confirmed and is refused, and nothing is passed on`);
    }
    {
      /* A Claude Code supervisor: its own agent is never asked, and a key in the claude-code:<id> form is the bare id. */
      const c = CELLS.find((x) => x.sup === CC);
      const [keySource, keySession] = split(c.key);
      const before = typedCount();
      const asked = agents['claude-code'].asked.length;
      const run = await ask(c.sup, [['relay', [c.sup, c.key, 'Run the tests.'], { via: 'command' }],
        ['relay', [`claude-code:${c.sup}`, c.key, 'And the writer.'], { via: 'command' }]]);
      eq([run.got.map((r) => [r.outcome, r.said, r.ok]), run.seen.map((r) => [r.caller, r.steward, r.via, r.call]), run.checked,
        agents['claude-code'].asked.length - asked],
      [Array(2).fill(['submitted', 'Sent: it reached the conversation as the user\'s message.', true]),
        [[CC, CC, 'command', { tool: 'supervise_relay', text: 'Run the tests.', to: c.key, action: 'send', asked: false }],
          [CC, CC, 'command', { tool: 'supervise_relay', text: 'And the writer.', to: c.key, action: 'send', asked: false }]],
        Array(2).fill({ action: 'send', how: 'transcript', yes: true }), 0],
      `${c.name}: request_relay with via command names the bare session id as caller, also when given as claude-code:<id>, so the window checks it by the transcript and asks no extension through confirmRequest()`);
      const typed = agents[keySource].typed.slice(before[keySource]);
      eq([typed, Object.keys(agents).filter((id) => id !== keySource).every((id) => typedCount()[id] === before[id])],
        [[[keySession, `Sent by the supervisor "${TITLES[CC]}" (${CC}) for the user:\nRun the tests.`],
          [keySession, `Sent by the supervisor "${TITLES[CC]}" (${CC}) for the user:\nAnd the writer.`]], true],
        `${c.name}: the message passed on goes through deliver() to the Codex conversation alone, its first line naming the supervisor by its bare id`);
    }

    /* ── peek() ── */
    {
      const PEEK = 'import peeking as P\nprint(json.dumps(P.peek(sys.argv[1], sys.argv[2])))';
      const each = await Promise.all(CELLS.map((c) => pyLater(plugin(c.sup), PEEK, [c.sup, c.key])));
      CELLS.forEach((c, i) => {
        const text = typeof each[i] === 'string' ? each[i] : JSON.stringify(each[i]);
        const lines = text.split('\n');
        const at = lines.indexOf('latest reply:');
        const head = c.key.includes(':') ? `source: ${split(c.key)[0] === 'codex' ? 'Codex Plus' : 'OpenCode Agent Plus'}` : `title: "${c.title}"; who set it is not recorded.`;
        eq([lines[0], at > 0 && lines.slice(at + 1).join('\n'), c.key.includes(':') ? fs.existsSync(planOf(c.key)) : false],
          [head, REPLIES[c.key], false],
          `${c.name}: peek() in the supervisor's plugin reads the conversation's latest reply, ${c.key.includes(':')
            ? 'from the reply file beside where the table records its plan, the plan not written yet' : 'from its transcript'}`);
      });
    }

    /* ── The supervisor's list ── */
    for (const c of CELLS) {
      const [sourceId, sessionId] = split(c.sup);
      const via = sourceId === 'claude-code' ? 'command' : 'tool';
      agents[sourceId].called(sessionId, 'supervise_manage', { op: 'take', key: ` ${c.title} ` });
      agents[sourceId].called(sessionId, 'supervise_manage', { op: 'all', value: 'on' });
      const run = await ask(c.sup, [['manage', [c.sup, 'take'], { key: ` ${c.title} `, via }], ['manage', [c.sup, 'all'], { value: 'on', via }]]);
      eq([run.got.map((r) => [r.outcome, r.said, r.ok]), run.seen.map((r) => [r.action, r.to, r.caller, r.via, r.call]), run.checked],
        [[['submitted', 'Done: Ticked.', true], ['submitted', 'Done: Turned on.', true]],
          [['take', c.title, c.sup, via, { tool: 'supervise_manage', text: '', op: 'take', key: ` ${c.title} `, value: '' }],
            ['all', 'on', c.sup, via, { tool: 'supervise_manage', text: '', op: 'all', key: '', value: 'on' }]],
          Array(2).fill(null).map((_, i) => ({ action: i ? 'all' : 'take', how: via === 'tool' ? 'confirmRequest' : 'transcript', yes: true }))],
        `${c.name}: request_manage take and all on are taken by the window with the call as given, ${via === 'tool'
          ? 'confirmed with the supervisor\'s agent' : 'checked by the transcript'}, and succeed`);
      taker.on = false;
      const alone = await ask(c.sup, [['manage', [c.sup, 'take'], { key: c.title, via, wait: 1 }]]);
      taker.on = true;
      const r = alone.got[0] || {};
      eq([r.outcome, r.reason, r.ok, alone.seen.length, leftover()],
        ['untaken', via === 'tool' ? 'no VS Code window took the request within 1 second. A supervisor outside Claude Code acts through Claude Code Plus, '
          + 'so it needs Claude Code Plus installed on this machine and open in a VS Code window.' : 'no VS Code window showing this supervisor conversation took the request.',
        false, 0, []],
        `${c.name}: with no window to take it, the request is withdrawn and comes back untaken, ${via === 'tool'
          ? 'saying a VS Code window with Claude Code Plus open is needed' : 'saying no window shows the supervisor'}`);
    }
  } finally {
    clearInterval(timer);
    b.close();
  }
};
