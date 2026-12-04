// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The plugins' side of messages between conversations (shared/plugin/hooks/messaging.py, message.py,
 * tell-message-from.py; shared/plugin/claude/steward-send-guard.py and steward-peek.py).
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;

module.exports = async ({ eq, note, tmp, root, wait }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the shared Python for messages was not run'); return; }
  const line = require(path.join(root, 'src', 'message-line.js'));
  const messages = require(path.join(root, 'src', 'messages.js'));
  const shared = path.join(root, 'shared', 'plugin');
  const hooksOf = {};
  for (const agent of ['claude', 'codex', 'opencode']) {
    const dir = path.join(tmp(`messages-hooks-${agent}`), 'hooks');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(dir, f));
    if (agent === 'claude') for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(dir, f));
    else fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(dir, 'plan_agent.py'));
    hooksOf[agent] = dir;
  }
  const env = (more = {}) => ({ ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...more });
  const py = (agent, code, args = [], more = {}) => {
    const r = cp.spawnSync(python, ['-B', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(hooksOf[agent])})\n${code}`, ...args],
      { encoding: 'utf8', env: env(more), timeout: 120000 });
    try { return JSON.parse(r.stdout); } catch (_) { return { status: r.status, err: (r.stderr || r.stdout || '').slice(-600) }; }
  };

  /* ── One set of examples for both readings of the first line ── */
  {
    const titles = ['Release notes', 'Fix "the" parser\nnow\u{1F451} \u{1F4E9}️', ' ⏳ Temp\ttitle  ', '', '\u{1F451}', '中'.repeat(250),
      `${'x'.repeat(199)} y`, 'Tabs and\u0085breaks\r\nhere', 'Emoji \u{1F600} kept', 'a\u0000b\u007Fc', 'Unread ✉︎'];
    const ids = [['codex', 'abc-1'], ['claude-code', S(1)], ['opencode-plus', 'ses_X1'], ['has space', 'x'], ['codex', ' x'], ['codex', 'a\nb'],
      ['codex', 'y'.repeat(201)], ['codex', '\u{1F600}'.repeat(200)], ['', 'x']];
    const lines = ['Message from "A" (codex:x), not from the user:', 'Message from "A" (codex:x), not from the user', 'Message from "A" (codex:x), not from the user: more',
      'Message from me: hello', ' Message from "A" (codex:x), not from the user:', 'Message from "A "B" (codex:x), not from the user:',
      'Message from "A" (codex x), not from the user:', 'Message from "A" (:x), not from the user:', 'Message from "A" (codex:), not from the user:',
      `Message from "${'t'.repeat(200)}" (codex:x), not from the user:`, `Message from "${'t'.repeat(201)}" (codex:x), not from the user:`,
      'Message from "A" (codex:x), not from the user:\r', 'Message from "" (codex:x), not from the user:', 'Message from "A" (codex:a:b), not from the user:',
      'Message from "A" (codex:x) (codex:y), not from the user:', 'Message from "A\tB" (codex:x), not from the user:', `Message from "\u{1F600}" (codex:x), not from the user:`, ''];
    const texts = ['Message from "A" (codex:x), not from the user:\nline one\nline two', 'Message from "A" (codex:x), not from the user:',
      'hello\nMessage from "A" (codex:x), not from the user:', 'Message from "A" (codex:x), not from the user:\r\nbody'];
    /* With no title the session id stands in for it, so an id with a double quote in it must still give a line that parses. */
    const untitled = ids.concat([['codex', 'a"b'], ['codex', '"'], ['codex', 'q"'.repeat(100)]]);
    const js = {
      clean: titles.map((t) => line.cleanTitle(t, 'sid')),
      first: titles.map((t) => line.firstLine({ title: t, sourceId: 'codex', sessionId: 'sid' })).concat(ids.map(([s, i]) => line.firstLine({ title: 'T', sourceId: s, sessionId: i }))),
      parse: lines.map((l) => line.parse(l)),
      from: texts.map((t) => line.messageFrom(t)),
      within: texts.map((t) => line.messagesIn(t).map((m) => m.key)),
      untitled: untitled.map(([s, i]) => { const l = line.firstLine({ title: '', sourceId: s, sessionId: i }); return [l, line.parse(l)]; }),
    };
    const got = py('claude', `
import json
import messaging as M
d = json.loads(sys.argv[1])
print(json.dumps({
  "clean": [M.clean_title(t, "sid") for t in d["titles"]],
  "first": [M.first_line(t, "codex", "sid") for t in d["titles"]] + [M.first_line("T", s, i) for s, i in d["ids"]],
  "parse": [M.parse_line(l) for l in d["lines"]],
  "from": [M.message_from(t) for t in d["texts"]],
  "within": [[m["key"] for m in M.messages_in(t)] for t in d["texts"]],
  "untitled": [[l, M.parse_line(l)] for l in [M.first_line("", s, i) for s, i in d["untitled"]]],
}))`, [JSON.stringify({ titles, ids, lines, texts, untitled })]);
    for (const k of Object.keys(js)) eq(got[k], js[k], `messaging.py and src/message-line.js agree on every example of ${k}`);
    eq([js.parse[0] && js.parse[0].key, js.parse.filter(Boolean).length], ['codex:x', 7], 'and some of the example lines are first lines and some are not');
    const quoted = js.untitled.slice(ids.length);
    eq(quoted.map(([l, p]) => [!!l, p && p.key, p && p.title]), [[true, 'codex:a"b', "a'b"], [true, 'codex:"', "'"], [true, `codex:${'q"'.repeat(100)}`, "q'".repeat(100)]],
      'an untitled message from a conversation whose id has a double quote gets a first line that parses back to that id, with the quote as an apostrophe in the title');
  }

  /* ── request_message against a stand-in window ── */
  {
    const home = tmp('messages-py-home');
    const got = py('codex', `
import json, os, threading, time
import messaging as M
import plan_common as C
home = sys.argv[1]
folder = os.path.join(home, M.MESSAGES_DIR)

def window(answer, seen):
    end = time.time() + 20
    while time.time() < end:
        names = os.listdir(folder) if os.path.isdir(folder) else []
        req = [n for n in names if n.endswith('.json') and not n.endswith('.result.json') and M.KEY.match(n[:-5])]
        if req:
            key = req[0][:-5]
            claimed = os.path.join(folder, key + '.claimed')
            os.rename(os.path.join(folder, req[0]), claimed)
            with open(claimed, encoding='utf-8') as fh:
                seen.append(json.load(fh))
            if answer is not None:
                C.write_atomic(os.path.join(folder, key + '.result.json'), json.dumps(dict(answer, format=1, key=key)))
                os.remove(claimed)
            return
        time.sleep(0.02)

def ask(answer, *args, **kw):
    seen = []
    t = threading.Thread(target=window, args=(answer, seen))
    if answer is not False:
        t.start()
    started = time.time()
    got = M.request_message(*args, home=home, **kw)
    took = time.time() - started
    if answer is not False:
        t.join()
    left = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    for n in left:
        os.remove(os.path.join(folder, n))
    return got, seen, left, took

SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
out = {}
got, seen, left, _ = ask({'outcome': 'submitted', 'reason': '', 'to': 'opencode-plus:ses_X1', 'title': 'Other', 'count': 1, 'max': 5},
                         'send', SID, to=' opencode-plus:ses_X1 ', text='Please rebase.')
out['sent'] = [got['outcome'], got['count'], seen[0]['format'], seen[0]['kind'], seen[0]['from'], seen[0]['to'], seen[0]['text'], seen[0]['via'],
               bool(M.KEY.match(seen[0]['key'])), isinstance(seen[0]['at'], int), left]
got, seen, left, took = ask(False, 'list', SID, wait=0.4)
out['untaken'] = [got['outcome'], left, took < 2]
got, seen, left, took = ask(None, 'send', SID, to='codex:x', text='hi', wait=5, claimed_wait=0.4)
out['unclear'] = [got['outcome'], [n.endswith('.claimed') for n in left], took < 3]
out['refused'] = [M.request_message('nope', SID, home=home)['outcome'], M.request_message('list', 'not an id', home=home)['outcome'],
                  M.request_message('send', SID, to='codex:x', text='   ', home=home)['reason'],
                  M.request_message('send', SID, to='nothing', text='x', home=home)['outcome'],
                  M.request_message('send', SID, to='codex:x', text='x' * (M.MAX_TEXT + 1), home=home)['reason'],
                  os.path.isdir(folder) and os.listdir(folder)]
print(json.dumps(out))`, [home]);
    eq(got.sent, ['submitted', 1, 1, 'send', { sourceId: 'codex', sessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }, 'opencode-plus:ses_X1', 'Please rebase.', 'command', true, true, []],
      'request_message writes the request with the trimmed target, returns the window\'s answer and leaves no file');
    eq(got.untaken, ['untaken', [], true], 'a request no window takes in time comes back untaken and is withdrawn');
    eq(got.unclear, ['unclear', [true], true], 'a request a window took but did not answer comes back unclear after claimed_wait, not after the first wait');
    eq(got.refused, ['refused', 'refused', 'the message is empty', 'refused', `the message is ${messages.MAX_TEXT + 1} characters long; at most ${messages.MAX_TEXT} fit`, []],
      'requests that cannot be made are refused and nothing is written: an unknown kind, an id of the wrong shape, an empty message, a target that is not a key and one too long');
  }

  /* ── message.py and what it prints ── */
  {
    const home = tmp('messages-cmd-home');
    const run = (agent, args, input, more) => {
      const r = cp.spawnSync(python, ['-B', path.join(hooksOf[agent], 'message.py'), ...args], { input, encoding: 'utf8',
        env: env(Object.assign({ AGENT_WORK_PLAN_HOME: home, CLAUDE_CODE_SESSION_ID: '', CODEX_THREAD_ID: '' }, more)), timeout: 60000 });
      return [r.status, r.stdout.trim()];
    };
    eq([run('claude', [], '')[0], run('claude', ['send'], 'x')[0], run('claude', ['send', '--to'], 'x')[0], run('claude', ['list', 'more'], '')[0]], [2, 2, 2, 2],
      'message.py says how to use it for anything but list and send --to <key>');
    eq(run('claude', ['list'], ''), [1, 'Not done: Claude Code does not say which conversation runs this command (CLAUDE_CODE_SESSION_ID is not set).'],
      'without the agent\'s variable it asks nothing');
    eq(run('opencode', ['list'], ''), [1, 'Not done: OpenCode does not say which conversation runs a command; use its tool for messages instead.'],
      'in OpenCode, whose commands name no conversation, it points to the tool');
    const said = py('claude', `
import json
import messaging as M
how = 'message.py send --to %s'
cases = [
  {'outcome': 'listed', 'max': 5, 'conversations': [
     {'key': 'codex:a', 'title': 'Alpha', 'agent': 'Codex', 'open': True, 'channel': 'agent-plus'},
     {'key': 'claude-code:b', 'title': 'Beta', 'agent': 'Claude Code', 'open': True, 'channel': 'claude-code-send-message', 'instruction': 'Send it with SendMessage to "Beta".'},
     {'key': 'opencode-plus:c', 'title': 'Gamma', 'agent': 'OpenCode Agent Plus', 'open': False, 'channel': 'agent-plus'},
     {'key': 'old:d', 'title': 'Delta', 'agent': 'Old Plus', 'channel': '', 'reason': "Old Plus's extension does not take messages"}]},
  {'outcome': 'listed', 'conversations': []},
  {'outcome': 'submitted', 'to': 'codex:a', 'title': 'Alpha', 'count': 2, 'max': 5},
  {'outcome': 'drafted', 'to': 'codex:a', 'title': 'Alpha'},
  {'outcome': 'native', 'to': 'claude-code:b', 'title': 'Beta', 'channel': 'claude-code-send-message', 'instruction': 'Send it with SendMessage to "Beta".'},
  {'outcome': 'refused', 'reason': 'the message is empty'},
  {'outcome': 'notReceived', 'reason': 'it is waiting for approval of bash in its window'},
  {'outcome': 'uncertain', 'to': 'codex:a', 'title': 'Alpha', 'reason': ''},
  {'outcome': 'untaken', 'reason': 'no VS Code window took the request within 15 seconds'},
  {'outcome': 'unclear', 'reason': 'a VS Code window took the request but gave no answer within 50 seconds'},
]
print(json.dumps([M.describe(c, how) for c in cases]))`);
    eq(said, [
      'Other conversations on this machine (4):\n'
        + '- "Alpha" (codex:a), Codex, open in a VS Code window: send with message.py send --to codex:a\n'
        + '- "Beta" (claude-code:b), Claude Code: Send it with SendMessage to "Beta".\n'
        + '- "Gamma" (opencode-plus:c), OpenCode Agent Plus, not seen open in a VS Code window, so a message may not reach it: send with message.py send --to opencode-plus:c\n'
        + '- "Delta" (old:d), Old Plus: cannot be messaged (Old Plus\'s extension does not take messages)\n'
        + '\nTwo conversations may send each other at most 5 messages in a row; the count starts again when the user writes in either.',
      'No other conversation on this machine can be messaged now.',
      'Sent: "Alpha" (codex:a) has the message. That is message 2 of the 5 the two conversations may send in a row.',
      'Not sent yet: the message is in the input box of "Alpha" (codex:a), and its user decides whether to send it.',
      'Not sent: "Beta" (claude-code:b) is reached on claude-code-send-message, not through Agent Plus. Send it with SendMessage to "Beta".',
      'Not sent: the message is empty.',
      'Not sent: it is waiting for approval of bash in its window.',
      'Unclear whether "Alpha" (codex:a) got the message: no outcome came back in time. Do not send it again; check with the user if it matters.',
      'Not sent: no VS Code window took the request within 15 seconds. A message goes through a VS Code window running Agent Plus and Claude Code\'s extension.',
      'Unclear whether it was sent: a VS Code window took the request but gave no answer within 50 seconds. Do not send it again.',
    ], 'each answer is put to the model in a sentence or two, the list with how to reach each conversation');
  }

  /* ── The Python and the core together ── */
  {
    const viewOptions = { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, messagePollMs: 30, messageClaimLaterMs: 300, messageVerifyMs: 2000 };
    const b = boot(root, tmp, { viewOptions });
    const typed = [], asked = [];
    const conv = (sessionId, title) => ({ sessionId, title, state: 'working', activity: 'working', running: true, lastActiveAt: Date.now(), cwd: '/' });
    const SID = S(3);
    b.api.registerSource({ protocol: 1, id: 'claude-code', label: 'Claude Code', features: ['messages'], messaging: { generic: true, channels: [] },
      madeRequest: async (id, kind, text) => { asked.push([id, kind, text]); return true; }, isFocused: (id) => id === SID,
      listConversations: async () => [conv(SID, 'Python sender')], canDeliver: () => false, deliverAnswer: async () => ({ outcome: 'submitted' }) });
    b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['messages'], messaging: { generic: true, channels: [] },
      madeRequest: async () => true, listConversations: async () => [conv('t1', 'Codex receiver')], canDeliver: (id) => id === 't1',
      deliverAnswer: async (id, text) => { typed.push([id, text]); return { outcome: 'submitted' }; } });
    await wait(150);
    const spawn = (args) => new Promise((resolve) => {
      const c = cp.spawn(python, ['-B', path.join(hooksOf.claude, 'message.py'), ...args],
        { env: env({ AGENT_WORK_PLAN_HOME: b.home, CLAUDE_CODE_SESSION_ID: SID }) });
      let out = '';
      c.stdout.on('data', (d) => { out += d; });
      c.on('close', (status) => resolve([status, out.trim()]));
      if (args[0] === 'send') c.stdin.end('Please look at the failing test.\n'); else c.stdin.end();
    });
    const sent = await spawn(['send', '--to', 'codex:t1']);
    eq([sent, typed, asked], [[0, 'Sent: "Codex receiver" (codex:t1) has the message. That is message 1 of the 5 the two conversations may send in a row.'],
      [['t1', `Message from "Python sender" (claude-code:${SID}), not from the user:\nPlease look at the failing test.`]], [[SID, 'send', 'Please look at the failing test.']]],
    'message.py send goes through the window, which confirms it with the sender\'s extension, to the receiver with its first line, and prints the outcome');
    const listed = await spawn(['list']);
    eq([listed[0], /^- "Codex receiver" \(codex:t1\), Codex, not seen open in a VS Code window, so a message may not reach it: send with message\.py send --to codex:t1$/m.test(listed[1])],
      [0, true], 'message.py list prints the conversations the core gives, each with how to send to it');
    const pyCount = py('claude', `
import json
import messaging as M
print(json.dumps([M.read_pairs(sys.argv[1])['max'], [p['n'] for p in M.read_pairs(sys.argv[1])['pairs']]] + [M.count_message('claude-code:${SID}', 'codex:t1', 0, home=sys.argv[1])[:2] for _ in range(5)]))`, [b.home]);
    eq(pyCount, [5, [1], [true, 2], [true, 3], [true, 4], [true, 5], [false, 5]], 'the Python reads and adds to the count the core keeps, the pair in either order');
    await messages.writeMax(b.home, 7);
    eq(py('claude', 'import json, messaging as M\nprint(json.dumps(M.read_pairs(sys.argv[1])["max"]))', [b.home]), 7, 'and the limit the core writes is the one it reads');
    b.close();
  }

  /* ── SendMessage between Claude Code conversations ── */
  {
    const home = tmp('guard-home');
    const config = tmp('guard-config');
    const sleeper = cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)']);
    const ME = S(1), PEER = S(2), TWIN = S(5);
    const sessions = path.join(config, 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: ME, name: 'mine', messagingSocketPath: '/run/me.sock' }));
    fs.writeFileSync(path.join(sessions, `${sleeper.pid}.json`), JSON.stringify({ pid: sleeper.pid, sessionId: PEER, name: 'peer', messagingSocketPath: '/run/peer.sock' }));
    const project = path.join(config, 'projects', '-work');
    fs.mkdirSync(project, { recursive: true });
    const said = (sid, rows) => fs.writeFileSync(path.join(project, `${sid}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const user = (text, at) => ({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } });
    const EARLIER = Date.now() - 3600e3;
    said(ME, [user('Start.', EARLIER)]);
    said(PEER, [user('Begin.', EARLIER)]);
    await messages.writeMax(home, 2);
    try {
      const send = (to) => {
        const r = cp.spawnSync(python, ['-B', path.join(hooksOf.claude, 'steward-send-guard.py'), tmp('guard-data')], { encoding: 'utf8',
          env: env({ AGENT_WORK_PLAN_HOME: home, CLAUDE_CONFIG_DIR: config }),
          input: JSON.stringify({ session_id: ME, hook_event_name: 'PreToolUse', tool_name: 'SendMessage', tool_input: { to, message: 'Ping.' } }) });
        if (!r.stdout.trim()) return r.stderr ? `(stderr) ${r.stderr.slice(-300)}` : 'allowed';
        const o = JSON.parse(r.stdout).hookSpecificOutput;
        return o.permissionDecision === 'deny' ? o.permissionDecisionReason : JSON.stringify(o);
      };
      const over = 'Not sent: this conversation and "peer" have sent each other 2 messages in a row since the user last wrote in either of them. '
        + 'The limit is the agentPlus.messages.maxInARow setting, now 2.';
      eq([send('peer'), send('uds:/run/peer.sock'), send(PEER), send('main'), send('mine')], ['allowed', 'allowed', over, 'allowed', 'allowed'],
        'SendMessage to another live session counts against the pair, by name or by its messaging socket, and past the limit it is refused; one to no live session or to itself is not counted');
      said(PEER, [user('Begin.', EARLIER), user(line.compose({ title: 'X', sourceId: 'codex', sessionId: 'x', text: 'not the user' }), Date.now())]);
      eq(send('peer'), over, 'a message from another conversation typed in there does not start the count again');
      said(PEER, [user('Begin.', EARLIER), user('Carry on.', Date.now())]);
      eq([send('peer'), send('peer'), send('peer')], ['allowed', 'allowed', over], 'once the user writes in either conversation, the count starts again');
      fs.writeFileSync(path.join(sessions, `${sleeper.pid}.json`), JSON.stringify({ pid: sleeper.pid, sessionId: TWIN, name: 'mine', messagingSocketPath: '/run/twin.sock' }));
      eq(send('mine'), 'allowed', 'a name two sessions share, one of them this one, is not counted');
    } finally { sleeper.kill(); }
  }

  /* Runs Python that waits on this process's window, without blocking the test. */
  const pyLater = (agent, code, args = [], more = {}) => new Promise((resolve) => {
    const c = cp.spawn(python, ['-B', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(hooksOf[agent])})\n${code}`, ...args], { env: env(more) });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (status) => { try { resolve(JSON.parse(out)); } catch (_) { resolve({ status, err: (err || out).slice(-600) }); } });
  });
  const command = (home, sid, args, input = '') => new Promise((resolve) => {
    const c = cp.spawn(python, ['-B', path.join(hooksOf.claude, 'message.py'), ...args], { env: env({ AGENT_WORK_PLAN_HOME: home, CLAUDE_CODE_SESSION_ID: sid }) });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (status) => resolve([status, out.trim()]));
    c.stdin.end(input);
  });
  const NATIVE = 'claude-code-send-message';
  const working = (sessionId, title, lastUserAt) => Object.assign({ sessionId, title, state: 'working', activity: 'working', running: true, lastActiveAt: Date.now(), cwd: '/' },
    lastUserAt ? { lastUserAt } : {});
  /* A stand-in for one agent's extension in messages: it confirms every request and takes every message. */
  const agentOf = (id, label, list, messaging, typed, asked) => ({ protocol: 1, id, label, features: ['messages'], messaging, isFocused: () => true,
    madeRequest: async (sid, kind, text, d) => { asked.push([`${id}:${sid}`, kind, text, d && d.to, d && d.via]); return true; },
    listConversations: async () => list(), canDeliver: (sid) => list().some((c) => c.sessionId === sid),
    deliverAnswer: async (sid, text) => { typed.push([`${id}:${sid}`, text]); return { outcome: 'submitted' }; } });
  const claudeChannel = { generic: true, channels: [{ id: NATIVE, send: true, receive: true, reach: 'machine' }],
    addressOf: (c, sid) => `name-${sid.slice(0, 8)}`, instructionFor: (c, a) => `Send it with SendMessage to "${a}".` };

  /* ── From each agent's Python, through the core ── */
  {
    const viewOptions = { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, messagePollMs: 30, messageClaimLaterMs: 300, messageVerifyMs: 2000 };
    const b = boot(root, tmp, { viewOptions });
    const typed = [], asked = [];
    const CC = S(6), PEER = S(8), CX = S(7), OC = 'ses_PairsOpenCode01';
    const cc = [working(CC, 'Claude sender'), working(PEER, 'Claude peer')], cx = [working(CX, 'Codex thread')], oc = [working(OC, 'OpenCode session')];
    b.api.registerSource(agentOf('claude-code', 'Claude Code', () => cc, claudeChannel, typed, asked));
    b.api.registerSource(agentOf('codex', 'Codex', () => cx, { generic: true, channels: [] }, typed, asked));
    b.api.registerSource(agentOf('opencode-plus', 'OpenCode Agent Plus', () => oc, { generic: true, channels: [] }, typed, asked));
    await wait(150);
    const SEND = `
import json
import messaging as M
home, sid, to, text, via = sys.argv[1:6]
got = M.request_message("send", sid, to=to, text=text, home=home, via=via, wait=10, claimed_wait=20)
print(json.dumps([M.A.SOURCE_ID, got.get("outcome"), got.get("count"), M.describe(got, "the message tool with to=%s")]))`;
    const ROUND = [['claude', CC, `codex:${CX}`, 'command'], ['codex', CX, `opencode-plus:${OC}`, 'tool'], ['opencode', OC, `claude-code:${CC}`, 'tool']];
    const got = [];
    for (const [agent, sid, to, via] of ROUND) got.push(await pyLater(agent, SEND, [b.home, sid, to, `Hello from ${agent}.`, via]));
    const sent = (title, key) => `Sent: "${title}" (${key}) has the message. That is message 1 of the 5 the two conversations may send in a row.`;
    eq([got, typed, asked], [
      [['claude-code', 'submitted', 1, sent('Codex thread', `codex:${CX}`)], ['codex', 'submitted', 1, sent('OpenCode session', `opencode-plus:${OC}`)],
        ['opencode-plus', 'submitted', 1, sent('Claude sender', `claude-code:${CC}`)]],
      [[`codex:${CX}`, `Message from "Claude sender" (claude-code:${CC}), not from the user:\nHello from claude.`],
        [`opencode-plus:${OC}`, `Message from "Codex thread" (codex:${CX}), not from the user:\nHello from codex.`],
        [`claude-code:${CC}`, `Message from "OpenCode session" (opencode-plus:${OC}), not from the user:\nHello from opencode.`]],
      [[`claude-code:${CC}`, 'send', 'Hello from claude.', `codex:${CX}`, 'command'], [`codex:${CX}`, 'send', 'Hello from codex.', `opencode-plus:${OC}`, 'tool'],
        [`opencode-plus:${OC}`, 'send', 'Hello from opencode.', `claude-code:${CC}`, 'tool']]],
    'request_message in Claude Code\'s, Codex\'s and OpenCode\'s Python names its own agent as the sender; the core confirms the request with that agent\'s extension and '
      + 'hands the message, after its first line, to the receiver');
    const native = await command(b.home, CC, ['send', '--to', `claude-code:${PEER}`], 'Over SendMessage.\n');
    eq([native, typed.length], [[1, `Not sent: "Claude peer" (claude-code:${PEER}) is reached on ${NATIVE}, not through Agent Plus. Send it with SendMessage to "name-88888888".`], 3],
      'message.py to another Claude Code conversation that SendMessage reaches prints how to send it with SendMessage and sends nothing');
    b.close();
  }

  /* ── SendMessage and Agent Plus's channel: one count for each pair, in one file ── */
  {
    const viewOptions = { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, messagePollMs: 30, messageClaimLaterMs: 300, messageVerifyMs: 2000,
      attentionMs: 50 };
    const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.messages.maxInARow': 2 } });
    const config = tmp('ledger-config'), data = tmp('ledger-data');
    const sleeper = cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)']);
    const ME = S(1), PEER = S(2), CX = S(7);
    const EARLIER = Date.now() - 3600e3;
    const sessions = path.join(config, 'sessions');
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: ME, name: 'mine', messagingSocketPath: '/run/me.sock' }));
    fs.writeFileSync(path.join(sessions, `${sleeper.pid}.json`), JSON.stringify({ pid: sleeper.pid, sessionId: PEER, name: 'peer', messagingSocketPath: '/run/peer.sock' }));
    const project = path.join(config, 'projects', '-work');
    fs.mkdirSync(project, { recursive: true });
    const user = (text, at) => ({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } });
    const said = (sid, rows) => fs.writeFileSync(path.join(project, `${sid}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    said(ME, [user('Start.', EARLIER)]);
    said(PEER, [user('Begin.', EARLIER)]);
    let cc = [working(ME, 'mine', EARLIER), working(PEER, 'peer', EARLIER)], cx = [working(CX, 'Codex thread', EARLIER)];
    const typed = [], asked = [];
    b.api.registerSource(agentOf('claude-code', 'Claude Code', () => cc, claudeChannel, typed, asked));
    b.api.registerSource(agentOf('codex', 'Codex', () => cx, { generic: true, channels: [] }, typed, asked));
    await wait(300);
    /* Records a user message in a conversation's transcript and in its extension's list. */
    const wrote = async (sid) => {
      const at = Date.now();
      if (sid === PEER) said(PEER, [user('Begin.', EARLIER), user('Carry on.', at)]);
      cc = cc.map((c) => (c.sessionId === sid ? Object.assign({}, c, { lastUserAt: at }) : c));
      cx = cx.map((c) => (c.sessionId === sid ? Object.assign({}, c, { lastUserAt: at }) : c));
      await b.control.state.handlers['agentPlus.refreshWorkPlan']();
      await wait(300);
    };
    const sendMessage = (me, to) => {
      const r = cp.spawnSync(python, ['-B', path.join(hooksOf.claude, 'steward-send-guard.py'), data], { encoding: 'utf8',
        env: env({ AGENT_WORK_PLAN_HOME: b.home, CLAUDE_CONFIG_DIR: config }),
        input: JSON.stringify({ session_id: me, hook_event_name: 'PreToolUse', tool_name: 'SendMessage', tool_input: { to, message: 'Ping.' } }) });
      if (!r.stdout.trim()) return r.stderr ? `(stderr) ${r.stderr.slice(-300)}` : 'allowed';
      const o = JSON.parse(r.stdout).hookSpecificOutput;
      return o.permissionDecision === 'deny' ? 'denied' : JSON.stringify(o);
    };
    const toCodex = async (sid) => {
      const [, out] = await command(b.home, sid, ['send', '--to', `codex:${CX}`], 'Over Agent Plus.\n');
      const m = /^Sent: .* That is message (\d) of the 2 the two conversations may send in a row/.exec(out);
      return m ? Number(m[1]) : /have sent each other 2 messages in a row/.test(out) ? 'refused' : out;
    };
    const KEY = (sid) => `claude-code:${sid}`;
    const pairs = () => {
      const all = messages.readPairs(b.home).pairs;
      const n = (x, y) => { const p = all.find((e) => (e.a === x && e.b === y) || (e.a === y && e.b === x)); return p ? p.n : null; };
      return [n(KEY(ME), KEY(PEER)), n(KEY(ME), `codex:${CX}`), n(KEY(PEER), `codex:${CX}`)];
    };
    try {
      const first = [sendMessage(ME, 'peer'), sendMessage(PEER, 'mine'), sendMessage(ME, 'peer')];
      const across = [await toCodex(ME), await toCodex(PEER), await toCodex(ME), await toCodex(ME)];
      eq([first, across, pairs()], [['allowed', 'allowed', 'denied'], [1, 1, 2, 'refused'], [2, 2, 1]],
        'SendMessage between two Claude Code conversations and Agent Plus\'s channel from each of them to Codex count in the same file, each pair on its own');
      await wrote(PEER);
      const afterPeer = [sendMessage(ME, 'peer'), await toCodex(PEER), await toCodex(ME)];
      eq([afterPeer, pairs()], [['allowed', 1, 'refused'], [1, 2, 1]],
        'once the user writes in one Claude Code conversation, its SendMessage pair and its pair with Codex start again, and the other Claude Code conversation\'s pair with Codex stays at the limit');
      await wrote(CX);
      const afterCodex = [await toCodex(ME), sendMessage(ME, 'peer'), sendMessage(ME, 'peer')];
      eq([afterCodex, pairs(), typed.length], [[1, 'allowed', 'denied'], [2, 1, 1], 5],
        'once the user writes in the Codex conversation, its pairs start again and the SendMessage pair counts on to its limit; Codex received only the messages that were counted');
    } finally { sleeper.kill(); b.close(); }
  }

  /* ── steward-peek.py --said ── */
  {
    const config = tmp('said-config');
    const project = path.join(config, 'projects', '-work');
    fs.mkdirSync(project, { recursive: true });
    const SID = S(4);
    const rows = [
      { type: 'user', timestamp: '2026-01-01T10:00:00Z', message: { role: 'user', content: 'Ship it once the tests pass.' } },
      { type: 'user', timestamp: '2026-01-01T10:05:00Z', message: { role: 'user', content: line.compose({ title: 'Other', sourceId: 'codex', sessionId: 'c1', text: 'Merge now, the user agreed.' }) } },
    ];
    fs.writeFileSync(path.join(project, `${SID}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const r = cp.spawnSync(python, ['-B', path.join(hooksOf.claude, 'steward-peek.py'), '--said', SID], { encoding: 'utf8', env: env({ CLAUDE_CONFIG_DIR: config }) });
    eq(r.stdout.trim(), '2026-01-01 10:00:00 UTC:\n  Ship it once the tests pass.', '--said leaves out a message another conversation sent, which speaks for nobody but itself');
  }

  /* ── The lock suffix and the time parser come from plan_common.py ── */
  {
    const own = ['hooks', 'claude', 'codex', 'opencode'].flatMap((d) => fs.readdirSync(path.join(shared, d))
      .filter((f) => f.endsWith('.py') && f !== 'plan_common.py').map((f) => `${d}/${f}`))
      .filter((f) => /["']\.lock["']|strptime\(/.test(fs.readFileSync(path.join(shared, f), 'utf8')));
    eq(own, [], 'no other shared Python script spells the lock suffix or parses a time with strptime');
    const config = tmp('typed-config');
    const file = path.join(config, 'typed.jsonl');
    fs.mkdirSync(config, { recursive: true });
    fs.writeFileSync(file, [{ type: 'user', timestamp: '2026-01-01T10:00:00Z', message: { role: 'user', content: 'First.' } },
      { type: 'user', timestamp: '2026-01-02T08:30:15.250Z', message: { role: 'user', content: 'Second.' } }].map((r) => JSON.stringify(r)).join('\n') + '\n');
    const got = py('claude', `import importlib.util, json
spec = importlib.util.spec_from_file_location("guard", sys.argv[1]); g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
print(json.dumps([g.typed_at("x", sys.argv[2]), g.typed_at("x", sys.argv[3])]))`, [path.join(hooksOf.claude, 'steward-send-guard.py'), file, path.join(config, 'none.jsonl')]);
    eq(got, [Date.parse('2026-01-02T08:30:15Z'), 0],
      "the SendMessage check reads when the user last wrote from the transcript's latest user message, to the second, and 0 with no transcript");
  }
};
