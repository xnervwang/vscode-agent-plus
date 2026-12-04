// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between the conversations of three agents (src/messages.js), with stand-ins registered as Claude Code's,
 * Codex's and OpenCode's extensions take part: Claude Code with SendMessage as a native channel, Codex and OpenCode with
 * Agent Plus's channel alone. Each of the nine directions between them, two conversations of one agent included; the
 * list each agent's conversation gets; a receiver whose extension does not take part, or that only another window has
 * open, or none; the count of each pair kept apart from the others; and requests no conversation of the agent made.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');

const NATIVE = 'claude-code-send-message';
/* How each agent's model writes a request: Claude Code runs message.py, Codex and OpenCode call a tool. */
const VIA = { 'claude-code': 'command', codex: 'tool', 'opencode-plus': 'tool' };
const LABEL = { 'claude-code': 'Claude Code', codex: 'Codex', 'opencode-plus': 'OpenCode Agent Plus', old: 'Old Plus' };
/* The title the first line gives each conversation: marks taken out, '"' made "'". */
const TITLE = { 'claude-code:cc-1': 'Claude one', 'claude-code:cc-2': "Claude 'two'", 'claude-code:cc-quiet': 'Claude quiet',
  'codex:cx-1': 'Codex one', 'codex:cx-2': 'Codex two', 'opencode-plus:ses_oc1': 'OpenCode one', 'opencode-plus:ses_oc2': 'OpenCode two' };
const BUSY = 'it is waiting for approval of bash in its window';

module.exports = async ({ eq, tmp, root, wait }) => {
  const messages = require(path.join(root, 'src', 'messages.js'));
  const answers = require(path.join(root, 'src', 'answers.js'));
  const attention = require(path.join(root, 'src', 'attention.js'));
  const viewOptions = { listWaitMs: 40, slowMs: 1e9, refreshMs: 1e9, answerPollMs: 25, messagePollMs: 30, messageClaimLaterMs: 300,
    messageVerifyMs: 300, attentionMs: 50 };
  const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (!(v = fn()) && Date.now() < end) await wait(20); return v; };
  const split = (key) => { const i = key.indexOf(':'); return { sourceId: key.slice(0, i), sessionId: key.slice(i + 1) }; };
  /* The user's last message in every conversation, an hour before any message is counted. */
  const EARLY = Date.now() - 3600e3;
  const conv = (sessionId, title) => ({ sessionId, title, state: 'idle', activity: 'stopped', running: true, lastActiveAt: Date.now(), lastUserAt: EARLY, cwd: '/' });

  /*
   * The three agents. Each records what it is typed, by receiver; answers a message with replies.get(receiver), or
   * submitted; and confirms a request only when its record holds that call, the text and the target that call(from, to,
   * text) put there, as an agent's own transcript would.
   */
  const agents = () => {
    const typed = [], asked = [], replies = new Map(), record = [], lists = {};
    const make = (id, list, messaging) => {
      lists[id] = list;
      return { protocol: 1, id, label: LABEL[id], features: ['messages'], messaging, isFocused: () => true,
        listConversations: async () => lists[id],
        canDeliver: (sid) => lists[id].some((c) => c.sessionId === sid),
        deliverAnswer: async (sid, text) => { typed.push([`${id}:${sid}`, text]); return replies.get(`${id}:${sid}`) || { outcome: 'submitted' }; },
        madeRequest: async (sid, kind, text, details) => {
          const to = details && details.to;
          asked.push([`${id}:${sid}`, kind, text, to, details && details.via]);
          return record.some((r) => r.from === `${id}:${sid}` && r.text === text && r.to === to);
        } };
    };
    const claude = make('claude-code', [conv('cc-1', 'Claude one \u{1F451}'), conv('cc-2', 'Claude "two"'), conv('cc-quiet', 'Claude quiet')], {
      generic: true, channels: [{ id: NATIVE, send: true, receive: true, reach: 'machine' }],
      /* cc-quiet has no SendMessage address now, as when no live session record names it. */
      addressOf: (c, sid) => (c === NATIVE && sid !== 'cc-quiet' ? `name-${sid}` : ''),
      instructionFor: (c, a) => `Send it with SendMessage to "${a}".` });
    const codex = make('codex', [conv('cx-1', 'Codex one'), conv('cx-2', 'Codex two')], { generic: true, channels: [] });
    const opencode = make('opencode-plus', [conv('ses_oc1', 'OpenCode one'), conv('ses_oc2', 'OpenCode two')], { generic: true, channels: [] });
    return { claude, codex, opencode, all: [claude, codex, opencode], typed, asked, replies,
      call: (from, to, text) => { record.push({ from, to, text }); },
      /* The user writes in conversation `key` at `at`. */
      wrote: (key, at) => {
        const { sourceId, sessionId } = split(key);
        lists[sourceId] = lists[sourceId].map((c) => (c.sessionId === sessionId ? Object.assign({}, c, { lastUserAt: at }) : c));
      } };
  };

  /* Read once and removed, as messaging.py reads an answer. */
  const answerOf = (home, key) => {
    const f = path.join(home, messages.DIR, `${key}.result.json`);
    let got = null;
    try { got = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; }
    try { fs.unlinkSync(f); } catch (_) { /* read once is enough */ }
    return got;
  };
  const ask = (home, request, ms) => { const key = messages.writeRequest(home, request); return until(() => answerOf(home, key), ms); };
  /* A request as the sender's agent writes it, in that conversation's name. */
  const forge = (b, from, to, text, ms) => ask(b.home, { kind: 'send', from: split(from), to, text, via: VIA[split(from).sourceId] }, ms);
  /* A send as the conversation makes it: the call goes in its agent's record, then its command or tool writes the request. */
  const send = (b, t, from, to, text, ms) => { t.call(from, to, text); return forge(b, from, to, text, ms); };
  const list = async (b, from) => {
    const l = await ask(b.home, { kind: 'list', from: split(from), via: VIA[split(from).sourceId] });
    return ((l && l.conversations) || []).map((c) => [c.key, c.agent, c.channel, c.instruction || '', c.reason ? 'with a reason' : ''])
      .sort((x, y) => (x[0] < y[0] ? -1 : 1));
  };
  const pairOf = (home, a, b) => {
    const p = messages.readPairs(home).pairs.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    return p ? p.n : null;
  };
  const first = (from, text) => `Message from "${TITLE[from]}" (${from}), not from the user:\n${text}`;
  const pick = (r) => r && [r.outcome, r.reason, r.to, r.title, r.count, r.max];

  /* ── Each direction between the three agents ── */
  {
    const t = agents();
    const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.messages.maxInARow': 50 } });
    const old = { protocol: 1, id: 'old', label: 'Old Plus', listConversations: async () => [conv('o-1', 'Old one')], canDeliver: () => true,
      deliverAnswer: async (sid, text) => { t.typed.push([`old:${sid}`, text]); return { outcome: 'submitted' }; } };
    for (const s of t.all.concat(old)) b.api.registerSource(s);
    await wait(150);
    /* deliver() writes one of these for each message it hands over. */
    const delivered = () => b.control.state.log.filter((l) => /message for /.test(l)).length;

    {
      const typed = t.typed.length, handed = delivered();
      const r = await send(b, t, 'claude-code:cc-1', 'claude-code:cc-2', 'Over SendMessage, please.');
      eq([r && r.outcome, r && r.channel, r && r.instruction, r && r.to, r && r.title, t.typed.length - typed, delivered() - handed,
        pairOf(b.home, 'claude-code:cc-1', 'claude-code:cc-2'), t.asked.slice(-1)],
      ['native', NATIVE, 'Send it with SendMessage to "name-cc-2".', 'claude-code:cc-2', "Claude 'two'", 0, 0, null,
        [['claude-code:cc-1', 'send', 'Over SendMessage, please.', 'claude-code:cc-2', 'command']]],
      'Claude Code to Claude Code, the receiver giving an address: the answer is native, with the sentence on how to send it with SendMessage; '
        + 'nothing goes through deliver() and nothing is counted here, once Claude Code confirmed the conversation made the request');
    }

    const GENERIC = [
      ['claude-code:cc-1', 'claude-code:cc-quiet', 'Claude Code to Claude Code, the receiver giving no address now'],
      ['claude-code:cc-1', 'codex:cx-1', 'Claude Code to Codex'],
      ['claude-code:cc-1', 'opencode-plus:ses_oc1', 'Claude Code to OpenCode'],
      ['codex:cx-2', 'claude-code:cc-2', 'Codex to Claude Code'],
      ['codex:cx-1', 'codex:cx-2', 'Codex to Codex'],
      ['codex:cx-1', 'opencode-plus:ses_oc2', 'Codex to OpenCode'],
      ['opencode-plus:ses_oc2', 'claude-code:cc-2', 'OpenCode to Claude Code'],
      ['opencode-plus:ses_oc2', 'codex:cx-2', 'OpenCode to Codex'],
      ['opencode-plus:ses_oc1', 'opencode-plus:ses_oc2', 'OpenCode to OpenCode'],
    ];
    for (const [from, to, what] of GENERIC) {
      const typed = t.typed.length, asked = t.asked.length, handed = delivered();
      const texts = ['First', 'Second', 'Third'].map((x) => `${x}, from ${from} to ${to}.`);
      t.replies.set(to, { outcome: 'submitted' });
      const r1 = await send(b, t, from, to, texts[0]);
      t.replies.set(to, { outcome: 'drafted' });
      const r2 = await send(b, t, from, to, texts[1]);
      t.replies.set(to, { outcome: 'notReceived', reason: BUSY });
      const r3 = await send(b, t, from, to, texts[2]);
      t.replies.delete(to);
      eq([pick(r1), pick(r2), pick(r3), t.typed.slice(typed), delivered() - handed, t.asked.slice(asked).map((a) => [a[0], a[3], a[4]]), pairOf(b.home, from, to)],
        [['submitted', '', to, TITLE[to], 1, 50], ['drafted', '', to, TITLE[to], 2, 50], ['notReceived', BUSY, to, TITLE[to], 2, 50],
          texts.map((x) => [to, first(from, x)]), 3, texts.map(() => [from, to, VIA[split(from).sourceId]]), 2],
        `${what}: on Agent Plus's channel through deliver(), each message typed into that conversation alone after a first line naming the sender; `
          + 'submitted and drafted come back as the receiver gave them with the count, and notReceived with its reason, its count given back');
    }

    {
      const KEYS = Object.keys(TITLE).concat('old:o-1').sort();
      const want = (from) => KEYS.filter((k) => k !== from).map((k) => {
        const { sourceId, sessionId } = split(k);
        if (sourceId === 'old') return [k, 'Old Plus', '', '', 'with a reason'];
        if (split(from).sourceId === 'claude-code' && sourceId === 'claude-code' && sessionId !== 'cc-quiet') {
          return [k, LABEL[sourceId], NATIVE, `Send it with SendMessage to "name-${sessionId}".`, ''];
        }
        return [k, LABEL[sourceId], 'agent-plus', '', ''];
      });
      const FROM = ['claude-code:cc-1', 'codex:cx-1', 'opencode-plus:ses_oc1'];
      const got = [];
      for (const f of FROM) got.push(await list(b, f));
      eq(got, FROM.map(want), 'the list a conversation of each agent gets names every other conversation with its agent and how to reach it: SendMessage with its sentence '
        + 'from Claude Code to a Claude Code conversation that has an address, Agent Plus\'s channel for every other one, and none, with a reason, for an extension that does not take messages');
    }

    {
      const typed = t.typed.length;
      const FROM = ['claude-code:cc-1', 'codex:cx-1', 'opencode-plus:ses_oc1'];
      const got = [];
      for (const f of FROM) got.push(await send(b, t, f, 'old:o-1', `To the old one, from ${f}.`));
      eq([got.map((r) => r && r.outcome), got.map((r) => !!r && /^Old Plus's extension does not take messages from other conversations/.test(r.reason)),
        t.typed.length - typed, FROM.map((f) => pairOf(b.home, f, 'old:o-1'))],
      [['refused', 'refused', 'refused'], [true, true, true], 0, [null, null, null]],
      'from each agent, a message to a conversation whose extension does not list \'messages\' is refused, naming that extension, and nothing is typed or counted');
    }

    {
      const typed = t.typed.length;
      const counts = () => GENERIC.map(([f, to]) => pairOf(b.home, f, to));
      const was = counts();
      const forged = await Promise.all([
        forge(b, 'claude-code:cc-1', 'codex:cx-1', 'Pretending to be Claude one.'),
        forge(b, 'codex:cx-1', 'codex:cx-2', 'Pretending to be Codex one.'),
        forge(b, 'opencode-plus:ses_oc1', 'opencode-plus:ses_oc2', 'Pretending to be OpenCode one.'),
        forge(b, 'claude-code:cc-2', 'claude-code:cc-1', 'Pretending to be Claude two, to a conversation SendMessage reaches.'),
        /* A text each conversation did send, to another conversation than the one it sent it to. */
        forge(b, 'claude-code:cc-1', 'opencode-plus:ses_oc2', 'First, from claude-code:cc-1 to codex:cx-1.'),
        forge(b, 'codex:cx-1', 'claude-code:cc-1', 'First, from codex:cx-1 to codex:cx-2.'),
        forge(b, 'opencode-plus:ses_oc1', 'codex:cx-1', 'First, from opencode-plus:ses_oc1 to opencode-plus:ses_oc2.'),
      ]);
      eq([forged.map((r) => r && r.outcome), forged.map((r) => !!r && / found no record that this conversation asked to send this message/.test(r.reason) && !r.instruction),
        t.typed.length - typed, counts()],
      [Array(7).fill('refused'), Array(7).fill(true), 0, was],
      'a request in the name of a conversation of any of the three that its agent has no record of, or that names another target than the call did, is refused with no way to send it, '
        + 'and nothing is typed or counted');
    }
    b.close();
  }

  /* ── The count of each pair, apart from the others ── */
  {
    const t = agents();
    const b = boot(root, tmp, { viewOptions, config: { 'agentPlus.messages.maxInARow': 2 } });
    for (const s of t.all) b.api.registerSource(s);
    await wait(150);
    const A = 'claude-code:cc-1', B = 'codex:cx-1', C = 'opencode-plus:ses_oc1';
    let n = 0;
    const go = async (from, to) => { const r = await send(b, t, from, to, `Message ${++n}.`); return r && [r.outcome, r.count]; };
    const user = async (key) => { t.wrote(key, Date.now()); await b.control.state.handlers['agentPlus.refreshWorkPlan'](); await wait(150); };
    const pairs = () => [pairOf(b.home, A, B), pairOf(b.home, A, C), pairOf(b.home, B, C)];

    const full = [await go(A, B), await go(B, A), await go(A, B), await go(A, C), await go(B, C), await go(C, B), await go(B, C)];
    eq([full, pairs()], [[['submitted', 1], ['submitted', 2], ['refused', 2], ['submitted', 1], ['submitted', 1], ['submitted', 2], ['refused', 2]], [2, 1, 2]],
      'with the setting at 2, Claude Code and Codex reach the limit counting both directions, and that leaves Claude Code and OpenCode, and Codex and OpenCode, '
        + 'to count on their own until they reach it too');
    await user(A);
    const afterA = [await go(B, C), await go(A, B), await go(A, C)];
    eq([afterA, pairs()], [[['refused', 2], ['submitted', 1], ['submitted', 1]], [1, 1, 2]],
      'once the user writes in the Claude Code conversation, its pairs with Codex and with OpenCode start again, and Codex and OpenCode, a pair it is not in, stay at the limit');
    await user(C);
    const afterC = [await go(B, C), await go(A, B), await go(A, B)];
    eq([afterC, pairs(), t.typed.length], [[['submitted', 1], ['submitted', 2], ['refused', 2]], [2, 1, 1], 9],
      'once the user writes in the OpenCode conversation, Codex and OpenCode start again while Claude Code and Codex count on, and only the messages counted were typed');
    b.close();
  }

  /* ── A receiver only another window has, or none ── */
  {
    const t = agents();
    const b = boot(root, tmp, { viewOptions });
    b.api.registerSource(t.claude);
    b.api.registerSource(t.codex);
    await wait(150);
    /* Sent first: it waits for deliver() to give up, while the rest goes on. */
    const lost = send(b, t, 'codex:cx-2', 'opencode-plus:ses_gone', 'Is anybody there?', answers.TAKE_MS + 8000);
    /* The other window, which has OpenCode's conversation open: its attention file and its part of the answers folder. */
    const dir = path.join(b.home, attention.ATTENTION_DIR);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'elsewhere-0a1b2c3d.json'), JSON.stringify({ format: 1, at: Date.now(), front: [], settled: [],
      items: [{ sourceId: 'opencode-plus', sessionId: 'ses_far', source: 'OpenCode Agent Plus', title: 'OpenCode far away', activity: 'working', here: true,
        lastActiveAt: Date.now(), lastUserAt: EARLY }] }));
    const far = [];
    const elsewhere = (features) => {
      const s = Object.assign({ protocol: 1, id: 'opencode-plus', label: 'OpenCode Agent Plus', canDeliver: (sid) => sid === 'ses_far',
        deliverAnswer: async (sid, text) => { far.push([sid, text]); return { outcome: 'submitted' }; } }, features ? { features } : {});
      const via = answers.throughSources((id) => (id === 'opencode-plus' ? s : null));
      const courier = new answers.Courier({ dir: path.join(b.home, 'answers'), canShow: via.canShow, hand: via.hand, finish: () => {} });
      const timer = setInterval(() => courier.pump(), 10);
      return { dispose() { clearInterval(timer); courier.dispose(); } };
    };
    let w = elsewhere(['messages']);
    await wait(200);
    const row = (await list(b, 'claude-code:cc-1')).find((r) => r[0] === 'opencode-plus:ses_far');
    const r1 = await send(b, t, 'claude-code:cc-1', 'opencode-plus:ses_far', 'Across windows, from Claude Code.');
    const r2 = await send(b, t, 'codex:cx-1', 'opencode-plus:ses_far', 'Across windows, from Codex.');
    eq([row, pick(r1), pick(r2), far],
      [['opencode-plus:ses_far', 'OpenCode Agent Plus', 'agent-plus', '', ''], ['submitted', '', 'opencode-plus:ses_far', 'OpenCode far away', 1, 5],
        ['submitted', '', 'opencode-plus:ses_far', 'OpenCode far away', 1, 5],
        [['ses_far', first('claude-code:cc-1', 'Across windows, from Claude Code.')], ['ses_far', first('codex:cx-1', 'Across windows, from Codex.')]]],
      'a conversation of an agent whose extension is only in another window is listed from that window\'s report, on Agent Plus\'s channel, and from Claude Code and from Codex '
        + 'the window that has it open takes the message, its first line naming the sender');
    w.dispose();
    w = elsewhere(null);
    const r3 = await send(b, t, 'claude-code:cc-1', 'opencode-plus:ses_far', 'To an older extension there.');
    eq([r3 && r3.outcome, !!r3 && /^OpenCode Agent Plus in the window that has it open does not take messages from other conversations/.test(r3.reason), r3 && r3.count,
      pairOf(b.home, 'claude-code:cc-1', 'opencode-plus:ses_far'), far.length],
    ['notReceived', true, 1, 1, 2], 'when the window that has it open runs an extension that does not list \'messages\', nothing is typed, the answer says why and the count is given back');
    w.dispose();
    const gone = await lost;
    eq([pick(gone), pairOf(b.home, 'codex:cx-2', 'opencode-plus:ses_gone')],
      [['notReceived', `no VS Code window that has the conversation open took it within ${answers.TAKE_MS / 1000} seconds`, 'opencode-plus:ses_gone', 'ses_gone', 0, 5], 0],
      'when no window has it open, the message comes back not received once deliver() stops waiting, its count given back');
    b.close();
  }
};
