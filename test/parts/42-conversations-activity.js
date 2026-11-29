// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A conversation's activity in the Conversations list (src/conversations.js) is its source's, except that once its turn
 * has ended, a question its plan put after the user's last message makes it wait for the user. A question from before
 * that message changes nothing, nor does any question of a conversation whose source gives no lastUserAt. The row says
 * "needs you" for the same questions that count it in the status bar and the session list.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp, root }) => {
  const conv = require(path.join(root, 'src', 'conversations.js'));
  const src = require(path.join(root, 'src', 'sources.js'));
  const { readPlanAt } = require(path.join(root, 'src', 'workplan.js'));
  const base = tmp('activity');
  const ws = path.join(base, 'ws'), plans = path.join(base, 'plans');
  for (const d of [ws, plans]) fs.mkdirSync(d);
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const lastUser = now - 3600e3;
  const ask = (asked, extra = {}) => [Object.assign({ title: 'pick', state: 'waiting', waitingOn: 'user', question: 'Which one?' },
    asked ? { asked: iso(asked) } : {}, extra)];
  const files = {};
  const plan = (id, nodes) => { const f = path.join(plans, id + '.json'); fs.writeFileSync(f, JSON.stringify({ nodes })); files[id] = f; };
  plan('later', ask(lastUser + 60e3));
  plan('earlier', ask(lastUser - 3 * 86400e3));
  plan('noUser', ask(now - 1000));
  plan('since', ask(0, { since: iso(lastUser + 5e3) }));
  plan('undated', ask(0));
  plan('stopped', ask(lastUser + 60e3));
  plan('busy', ask(lastUser + 60e3));
  const planOf = (sourceId, id) => ({ file: files[id] || '', plan: files[id] ? readPlanAt(files[id], id) : null });
  const C = (o) => src.conversation(Object.assign({ cwd: ws, running: true, lastActiveAt: now, lastUserAt: lastUser }, o));
  const data = conv.assemble({ folders: [ws], planOf, now, lists: [{ sourceId: 'claude-code', conversations: [
    C({ sessionId: 'later', state: 'unread' }),
    C({ sessionId: 'earlier', state: 'unread' }),
    C({ sessionId: 'noUser', state: 'working', activity: 'working', lastUserAt: undefined }),
    C({ sessionId: 'since', state: 'idle', activity: 'background' }),
    C({ sessionId: 'undated', state: 'idle' }),
    C({ sessionId: 'stopped', state: 'working', activity: 'working', running: false }),
    C({ sessionId: 'busy', state: 'working', activity: 'working', unseen: true }),
    C({ sessionId: 'plain', state: 'idle', activity: 'background' }),
  ] }] });
  const all = data.running.concat(data.stopped);
  const of = (id) => { const c = all.find((x) => x.sessionId === id); return c ? [c.activity, c.unseen, c.state] : null; };
  eq([of('later'), of('earlier')], [['waiting', true, 'needs'], ['stopped', true, 'unread']],
    'a question put after the last user message makes the conversation wait for the user and need them; one put days before does not');
  eq(of('noUser'), ['working', false, 'working'], 'with no lastUserAt the activity and the state are the source\'s, question or not');
  eq([of('since'), of('undated'), of('plain')], [['waiting', false, 'needs'], ['stopped', false, 'idle'], ['background', false, 'idle']],
    'a question with no asked time is dated by its row\'s since, and one with neither is not taken to be new');
  const asks = (id) => (all.find((x) => x.sessionId === id) || {}).asksYou;
  const needs = (id) => (all.find((x) => x.sessionId === id) || {}).needs;
  eq(['later', 'earlier', 'noUser', 'since', 'undated', 'busy', 'plain', 'stopped'].map(asks), [true, false, false, true, false, true, false, true],
    'a question holds the conversation up when it came after the last user message, even while a turn runs or once it no longer runs; '
      + 'with no lastUserAt from the source, none does');
  eq(['later', 'earlier', 'noUser', 'since', 'undated', 'busy', 'plain', 'stopped'].map(needs), [true, false, false, true, false, true, false, true],
    'and those are the ones that need the user, as the session list counts them');
  eq(of('busy'), ['working', true, 'needs'], 'a new question makes the conversation wait only once the running turn ends, since the user sees the question in the reply that ends that turn');
  eq(of('stopped'), ['waiting', false, 'needs'], 'a conversation no longer running still waits on a question it put after the user last wrote');
  const drop = C({ sessionId: 'x', state: 'working', activity: 'working', running: false });
  eq(conv.activityOf(drop, []), 'stopped', 'a conversation no longer running has stopped, whatever its source said it was doing');
  eq(conv.activityOf({ sessionId: 'raw', state: 'prompt', running: true }, []), 'waiting',
    'a conversation that did not come through the source reader is worked out from its state');
};
