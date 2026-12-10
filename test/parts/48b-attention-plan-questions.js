// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A question in a conversation's plan is announced once, with its words. A conversation that a timer runs waits on that
 * question again after each turn, and neither the window that told the user nor any other window announces it again.
 * A newer question is announced, and a wait on the agent itself, such as an approval, is announced each time it starts.
 */
const path = require('path');

module.exports = async ({ eq, tmp, root }) => {
  const at = require(path.join(root, 'src', 'attention.js'));
  const src = require(path.join(root, 'src', 'sources.js'));
  const conversations = require(path.join(root, 'src', 'conversations.js'));
  const settle = (ms = 25) => new Promise((r) => setTimeout(r, ms));
  let clock = 7000000;
  const settings = { enabled: true, finished: true, waiting: true };
  const userAt = clock - 60000;
  const Q1 = 'Keep the results of the first run or run it again on the larger machine?';
  const Q2 = 'Which of the two configurations goes into the report?';
  const plan = (...qs) => ({ nodes: qs.map(([question, asked]) => ({ title: question, state: 'waiting', waitingOn: 'user', question, asked, since: asked })) });
  const base = { sessionId: 'x', title: 'Nightly benchmark', cwd: '/w', running: true, lastUserAt: userAt };
  /* The conversation as the core lists it once it has read the plan (src/views.js). */
  const idle = (p) => conversations.withPlan(src.conversation(Object.assign({ state: 'idle', activity: 'stopped', unseen: false }, base)), p);
  const working = () => conversations.withPlan(src.conversation(Object.assign({ state: 'working', activity: 'working' }, base)), null);
  const approving = () => conversations.withPlan(src.conversation(Object.assign({ state: 'prompt', activity: 'waiting',
    waitingFor: { kind: 'permission', tool: 'Bash' } }, base)), null);
  const lists = (c) => [{ sourceId: 'claude-code', label: 'Claude Code', conversations: [c] }];
  const make = (dir, name, { focused = false } = {}) => {
    const w = { focused, shown: [] };
    w.att = at.createAttention({ dir, windowId: `${name}-00000000`, now: () => clock, focused: () => w.focused, shownHere: () => false,
      settings: () => settings, warmupMs: 0, batchMs: 10, show: (text) => { w.shown.push(text); } });
    return w;
  };
  const fresh = (w) => w.shown.splice(0);
  const round = async (...ws) => { for (const w of ws) w.att.refresh(); await settle(); for (const w of ws) w.att.refresh(); };
  const asks = (q) => `"Nightly benchmark" has a question for you in its plan: ${q}`;

  eq([idle(plan([Q1, userAt + 1000])).waitingFor, idle(plan([Q1, userAt + 1000], [Q2, userAt + 3000], ['Asked before', userAt - 1000])).waitingFor],
    [{ kind: 'planQuestion', asked: userAt + 1000, text: Q1 }, { kind: 'planQuestion', asked: userAt + 3000, text: Q2 }],
    'the wait on the plan carries the newest question put after the user\'s last message, when it was asked and its words');
  const long = 'Pick one of these: ' + 'the first, the second, the third, '.repeat(8) + 'or none.';
  const said = at.message({ kind: 'waiting', title: 'T', source: 'Claude Code', waitingFor: { kind: 'planQuestion', asked: 1, text: long } }, { several: false });
  eq([at.message({ kind: 'waiting', title: 'T', source: 'Claude Code', waitingFor: { kind: 'planQuestion', asked: 1, text: 'Ship it' } }, { several: false }),
    said.endsWith('…'), said.length - '"T" has a question for you in its plan: '.length,
    at.message({ kind: 'waiting', title: 'T', source: 'Claude Code', waitingFor: { kind: 'planQuestion' } }, { several: false })],
  ['"T" has a question for you in its plan: Ship it.', true, 120, '"T" has a question for you in its plan.'],
  'the notice quotes the question, cut to 120 characters, and without its words reads as before');

  /* One window reports the conversation; the focused window tells the user. */
  {
    const dir = path.join(tmp('plan-once'), 'attention');
    const a = make(dir, 'pa'), f = make(dir, 'pf', { focused: true });
    const first = plan([Q1, userAt + 1000]);
    a.att.publish(lists(idle(first)));
    await round(a, f);
    const told = fresh(f);
    const again = [];
    for (let i = 0; i < 3; i++) {
      clock += 25 * 60000;
      a.att.publish(lists(working()));
      f.att.publish([]);
      await round(a, f);
      a.att.publish(lists(idle(first)));
      await round(a, f);
      again.push(...fresh(f));
    }
    eq([told, again], [[asks(Q1)], []],
      'a conversation that a timer runs waits on the same plan question after every turn, and the question is announced once');

    clock += 60000;
    const both = plan([Q1, userAt + 1000], [Q2, clock - 1000]);
    a.att.publish(lists(working()));
    await round(a, f);
    a.att.publish(lists(idle(both)));
    await round(a, f);
    const newer = fresh(f);
    const dialogs = [];
    for (let i = 0; i < 2; i++) {
      clock += 60000;
      a.att.publish(lists(working()));
      await round(a, f);
      a.att.publish(lists(approving()));
      await round(a, f);
      dialogs.push(...fresh(f));
    }
    clock += 60000;
    a.att.publish(lists(working()));
    await round(a, f);
    a.att.publish(lists(idle(both)));
    await round(a, f);
    eq([newer, dialogs, fresh(f)], [[asks(Q2)], ['"Nightly benchmark" is waiting for you to approve Bash.', '"Nightly benchmark" is waiting for you to approve Bash.'], []],
      'a newer question is announced, and so is every approval the agent asks for; after those approvals, the newer question is not announced again');
    for (const w of [a, f]) w.att.dispose();
  }

  /* Two windows the user moves between: what one told is not told again by the other. */
  {
    const dir = path.join(tmp('plan-windows'), 'attention');
    const a = make(dir, 'qa'), f1 = make(dir, 'q1', { focused: true }), f2 = make(dir, 'q2');
    const first = plan([Q1, clock - 1000]);
    a.att.publish(lists(idle(first)));
    await round(a, f1, f2);
    const before = [fresh(f1), fresh(f2)];
    f1.focused = false;
    f2.focused = true;
    await round(a, f1, f2);
    const moved = [fresh(f1), fresh(f2)];
    clock += 30000;
    a.att.publish(lists(working()));
    await round(a, f1, f2);
    a.att.publish(lists(idle(first)));
    await round(a, f1, f2);
    const after = [fresh(f1), fresh(f2)];
    f2.focused = false;
    f1.focused = true;
    await round(a, f1, f2);
    const back = [fresh(f1), fresh(f2)];
    clock += 30000;
    a.att.publish(lists(working()));
    await round(a, f1, f2);
    a.att.publish(lists(idle(plan([Q1, first.nodes[0].asked], [Q2, clock - 1000]))));
    await round(a, f1, f2);
    eq([before, moved, after, back, [fresh(f1), fresh(f2)]], [[[asks(Q1)], []], [[], []], [[], []], [[], []], [[asks(Q2)], []]],
      'a plan question one window told the user of is not announced again by the other window, not even after the next turn, while a newer question is');
    for (const w of [a, f1, f2]) w.att.dispose();
  }
};
