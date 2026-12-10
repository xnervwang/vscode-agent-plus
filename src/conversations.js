// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Builds the list for the Conversations view (src/conversations-view.js) from every registered source. From
 * src/conversations.js of vscode-claude-code-extras bb28f51: assemble() and what it needs, without Claude Code's own
 * listing, which stays in that extension's source.
 *
 * A conversation's state (turn running, permission prompt, unread reply, idle) is its source's. Its plan adds the
 * `doing` rows and the questions on rows waiting on the user; a question asked after the user's last message marks the
 * conversation as needing the user, as its dot does (src/session-rules.js).
 *
 * The source also reports its activity (working, background, waiting, stopped), and a question put after the user's
 * last message (`lastUserAt`) makes it waiting.
 */
const fs = require('fs');
const { OPEN_STATES, countUnknown } = require('./workplan');
const { folderTest, planQuestions } = require('./folders');
const { topRows } = require('./brief');
const { dotOf, needsYou } = require('./session-rules');
const { ACTIVITIES, activityOfState } = require('./sources');

/* Stopped conversations are listed only while their plan was written within this many days. */
const CLOSED_DAYS = 7;

/* Sort order: what most needs the user comes first. */
const RANK = { prompt: 0, needs: 1, working: 2, unread: 3, idle: 4 };

function doingRows(nodes, prefix = '', out = []) {
  (nodes || []).forEach((n, i) => {
    const num = (prefix ? prefix + '.' : '') + (i + 1);
    if (n.state === 'doing') out.push({ row: num, title: n.title, since: n.since || 0, note: n.note || '' });
    doingRows(n.children, num, out);
  });
  return out;
}

function openCount(nodes) {
  return (nodes || []).reduce((n, x) => n + (OPEN_STATES.includes(x.state) ? 1 : 0) + openCount(x.children), 0);
}

/* `questions` are the plan's, each with `since`, when it was asked. A question with no time does not count as new. A
   question reaches the user only in the reply that ends its turn, so while the turn runs the conversation does not
   wait on it. */
function activityOf(c, questions) {
  const own = c.running === false ? 'stopped' : ACTIVITIES.includes(c.activity) ? c.activity : activityOfState(c.state);
  const after = c.lastUserAt > 0 ? c.lastUserAt : 0;
  return own !== 'working' && after && (questions || []).some((q) => q.since > after) ? 'waiting' : own;
}

/* A conversation as a source listed it, with the questions of `plan` taken into its activity. A plan question as the
   reason, the core's or the source's own, gets the time and the words of the newest question put after the user's last
   message: the notices name that question, and announce each one once (src/attention.js). */
function withPlan(c, plan) {
  const questions = planQuestions(plan && plan.nodes);
  const activity = activityOf(c, questions);
  const own = activity === 'waiting' && c.activity === 'waiting' && c.running !== false;
  let waitingFor = activity !== 'waiting' ? null : own ? c.waitingFor || null : { kind: 'planQuestion' };
  if (waitingFor && waitingFor.kind === 'planQuestion') {
    const after = c.lastUserAt > 0 ? c.lastUserAt : 0;
    const newest = after ? questions.filter((q) => q.since > after).sort((a, b) => b.since - a.since)[0] : null;
    if (newest) waitingFor = { kind: 'planQuestion', asked: newest.since, text: newest.question };
  }
  return Object.assign({}, c, { activity, waitingFor });
}

/* A source that gives no plan path is believed about hasPlan. */
function entry(c, plan, located) {
  const nodes = plan && plan.nodes;
  const questions = planQuestions(nodes).map((q) => ({
    row: q.num, title: q.title, question: q.question, since: q.since, state: q.state, note: q.note, detail: q.detail }));
  /* The dot, as the session list draws it (src/session-rules.js). */
  const own = c.running === false ? 'stopped' : ACTIVITIES.includes(c.activity) ? c.activity : activityOfState(c.state);
  const asks = c.lastUserAt > 0 && questions.some((q) => q.since > c.lastUserAt);
  /* A question put after the user last wrote makes `state` needs even while the turn still runs, so `turn` keeps the
     state as it would be without that question. */
  const turn = c.running ? c.state : 'idle';
  let state = turn;
  if (asks && state !== 'prompt') state = 'needs';
  const dot = dotOf({ activity: own, waitingFor: own === 'waiting' ? c.waitingFor || null : null, asks });
  const top = nodes && nodes.find((n) => OPEN_STATES.includes(n.state));
  const activity = activityOf(c, questions);
  return {
    sessionId: c.sessionId, cwd: c.cwd, running: c.running, state, turn, questions,
    activity, unseen: c.unseen === true,
    /* As withPlan() gives it. */
    waitingFor: activity !== 'waiting' ? null : own === 'waiting' ? c.waitingFor || null : { kind: 'planQuestion' },
    dot,
    /* `needs` is by the session list's rule for Needs you, so that this view and the list agree on which conversations
       need the user. */
    asksYou: asks, needs: needsYou({ activity: own, asks }),
    doing: doingRows(nodes), open: openCount(nodes), unknown: countUnknown(nodes),
    hasPlan: located || plan ? !!(plan && !plan.error) : c.hasPlan === true,
    title: c.title || (plan && plan.title) || (top && top.title) || c.sessionId,
    since: c.lastActiveAt || 0,
    brief: (plan && plan.brief) || null, top: topRows(nodes),
  };
}

const order = (a, b) => (RANK[a.state] - RANK[b.state]) || (b.since - a.since);

const mtimeOf = (file) => { try { return fs.statSync(file).mtimeMs; } catch (_) { return 0; } };

/*
 * { running: [...], stopped: [...] } from every source's list. A conversation outside the window's workspace folders is
 * left out; a stopped one is kept only while its plan has open rows and was written in the last CLOSED_DAYS. Rows are
 * keyed by (sourceId, sessionId), since two sources can use the same session id.
 */
function assemble({ lists, folders, planOf, now = Date.now(), modified = mtimeOf, inFolder = folderTest(folders) }) {
  const running = [], stopped = [], seen = new Set();
  for (const { sourceId, conversations } of lists || []) {
    for (const c of conversations || []) {
      const key = JSON.stringify([sourceId, c.sessionId]);
      if (seen.has(key) || !c.cwd || !inFolder(c.cwd)) continue;
      const { plan, file } = planOf(sourceId, c.sessionId);
      if (!c.running) {
        if (!plan || !openCount(plan.nodes)) continue;
        const at = file ? modified(file) : 0;
        if (!at || now - at > CLOSED_DAYS * 86400e3) continue;
      }
      seen.add(key);
      (c.running ? running : stopped).push(Object.assign(entry(c, plan, !!file), { sourceId }));
    }
  }
  running.sort(order);
  stopped.sort(order);
  return { running, stopped, at: now };
}

module.exports = { assemble, entry, activityOf, withPlan, doingRows, openCount, RANK, CLOSED_DAYS };
