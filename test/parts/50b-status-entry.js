// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The Conversations entry in the status bar (src/views.js): the number of conversations that need the user, the list of
 * them in its tooltip, or the number running when none does. The sources here keep no session list, so it counts, each
 * once, their conversations in the Conversations view whose plan asks a question after the user's last message
 * (src/conversations.js needs) and those the attention watcher (src/attention.js) finds waiting for the user; one that
 * stopped with an unread reply is left out. The Conversations view's badge shows the same number in the same words.
 * With a session list, test/parts/50c-needs-one-count.js.
 */
const fs = require('fs');
const path = require('path');
const { boot } = require('../boot');
/* The text of the status bar entry's Markdown tooltip, without the Markdown. */
const plainOf = (t) => (t && typeof t.value === 'string' ? t.value.replace(/\*\*/g, '').replace(/ {2}\n|\n\n/g, '\n').replace(/\\([!-/:-@[-`{-~])/g, '$1') : t);

module.exports = async ({ eq, tmp, root, wait }) => {
  const ws = tmp('ws'), plans = tmp('plans');
  const b = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100 } });
  const { vscode, control } = b;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  const changed = new vscode.EventEmitter();
  let list = [];
  /* Every question is asked now, after the user's last message an hour ago. */
  const plan = (id, questions) => fs.writeFileSync(path.join(plans, id + '.json'), JSON.stringify({ nodes: [{ title: 'build', state: 'doing' }]
    .concat(Array.from({ length: questions }, (_, i) => ({ title: `ask ${i + 1}`, state: 'waiting', waitingOn: 'user', question: `Q${i + 1}?`,
      asked: new Date().toISOString() }))) }));
  /* The list puts the most recently active first, so this keeps them in the order they are given in. */
  let age = 0;
  const conv = (id, title, running = true) => ({ sessionId: id, title, cwd: ws, state: 'idle', running, lastActiveAt: Date.now() - 1000 * ++age,
    lastUserAt: Date.now() - 3600e3 });
  b.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(plans, id + '.json'), planDir: () => plans,
    listConversations: async () => list, onDidChangeConversations: changed.event });
  const entry = () => control.state.status.find((i) => i.id === 'agentPlus.conversations');
  const badge = () => control.state.views['agentPlus.conversations'].badge;
  /* A change is listed again only after the debounce. */
  const look = async (convs, text) => {
    list = convs;
    changed.fire();
    for (let t = 0; t < 5000 && entry().text !== '$(comment-discussion) ' + text; t += 50) await wait(50);
    const e = entry();
    return [e.shown, e.text, plainOf(e.tooltip), e.backgroundColor ? 'background ' + e.backgroundColor.id : e.color ? e.color.id : null];
  };

  plan('a', 0);
  plan('b', 0);
  eq(await look([conv('a', 'Alpha'), conv('b', 'Beta')], 'Conversations 2'),
    [true, '$(comment-discussion) Conversations 2', 'Show the conversations of this workspace', null],
    'with no question waiting, the entry just shows how many conversations run, with no background colour');
  eq(badge(), undefined, 'and the Conversations view has no badge');

  plan('a', 2);
  plan('b', 1);
  plan('c', 3);
  eq(await look([conv('a', 'Alpha'), conv('b', 'Beta'), conv('c', 'Gamma', false)], '3 conversations need you'),
    [true, '$(comment-discussion) 3 conversations need you', '3 conversations need you:\nWaiting for your answer to a question in their plan:\nAlpha · 2 questions\nBeta · 1 question\nGamma · 3 questions', null],
    'it counts conversations, not questions: 3 for six questions, Gamma included though it has stopped');
  eq(badge(), { value: 3, tooltip: '3 conversations need you' },
    'the Conversations view\'s badge shows the same 3, with the same tooltip');

  plan('b', 0);
  eq(await look([conv('a', 'Alpha'), conv('b', 'Beta')], '1 conversation needs you'),
    [true, '$(comment-discussion) 1 conversation needs you', '1 conversation needs you:\nWaiting for your answer to a question in their plan:\nAlpha · 2 questions', null],
    'with one left the text is singular');
  eq(badge(), { value: 1, tooltip: '1 conversation needs you' }, 'and so is the badge\'s');

  const many = Array.from({ length: 12 }, (_, i) => { plan(`m${i}`, 1); return conv(`m${i}`, `Task ${i + 1}`); });
  const [, text, tip] = await look(many, '12 conversations need you');
  eq([text, tip.split('\n').length, tip.split('\n')[11], tip.split('\n').pop()],
    ['$(comment-discussion) 12 conversations need you', 13, 'Task 10 · 1 question', 'and 2 more'],
    'the tooltip lists ten of them, then says how many more there are');

  plan('s', 1);
  const odd = '# 1. *Fix* [the](https://x.io) <b>tag</b> `code` $(zap)  _x_ \\ |';
  await look([conv('s', odd)], '1 conversation needs you');
  const md = entry().tooltip;
  eq([md instanceof vscode.MarkdownString, md.value, entry().accessibilityInformation],
    [true, '1 conversation needs you\\:\n\n**Waiting for your answer to a question in their plan\\:**  \n'
      + '\\# 1\\. \\*Fix\\* \\[the\\]\\(https\\:\\/\\/x\\.io\\) \\<b\\>tag\\<\\/b\\> \\`code\\` \\$\\(zap\\) \\_x\\_ \\\\ \\| · 1 question',
    { label: `1 conversation needs you, 1 conversation needs you:\nWaiting for your answer to a question in their plan:\n${odd} · 1 question` }],
    'the tooltip is Markdown, with each group\'s heading in bold and the punctuation of titles escaped; the screen reader label has the same lines as plain text');

  vscode.env.language = 'zh-cn';
  eq(await look([conv('a', 'Alpha'), conv('b', 'Beta')], '1 个对话等你'),
    [true, '$(comment-discussion) 1 个对话等你', '1 个对话等你：\n在等你回答计划里问题的：\nAlpha · 2 个问题', null],
    'with VS Code\'s display language set to Chinese, the entry and its tooltip use the Chinese strings');
  eq(badge(), { value: 1, tooltip: '1 个对话等你' }, 'and so does the badge');
  b.close();

  /* With the attention watcher counting too. */
  {
    const ws2 = tmp('ws2'), plans2 = tmp('plans2');
    let views = null;
    const q = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20,
      attentionWarmupMs: 0, attentionBatchMs: 10, debounceMs: 10 }, views: (h, o) => (views = require(path.join(root, 'src', 'views.js')).create(h, o)) });
    q.vscode.workspace.workspaceFolders = [{ uri: q.vscode.Uri.file(ws2) }];
    const ask = (id) => fs.writeFileSync(path.join(plans2, id + '.json'), JSON.stringify({ nodes: [{ title: 'build', state: 'doing' },
      { title: 'ask', state: 'waiting', waitingOn: 'user', question: 'Which one?', asked: new Date().toISOString() }] }));
    ask('a');
    ask('b');
    ask('e');
    const at = Date.now() - 60e3, user = Date.now() - 3600e3;
    const listed = [
      { sessionId: 'a', title: 'Alpha', cwd: ws2, state: 'prompt', activity: 'waiting', running: true, lastActiveAt: at, lastUserAt: user, waitingFor: { kind: 'permission', tool: 'Bash' } },
      { sessionId: 'b', title: 'Beta', cwd: ws2, state: 'idle', running: true, lastActiveAt: at - 1000, lastUserAt: user },
      { sessionId: 'c', title: 'Gamma', cwd: ws2, state: 'prompt', activity: 'waiting', running: true, lastActiveAt: at - 2000, lastUserAt: user },
      { sessionId: 'd', title: 'Delta', cwd: ws2, state: 'unread', activity: 'stopped', unseen: true, running: true, lastActiveAt: at - 3000, lastUserAt: user },
      { sessionId: 'e', title: 'Epsilon', cwd: ws2, state: 'needs', activity: 'waiting', running: true, lastActiveAt: at - 4000, lastUserAt: user, waitingFor: { kind: 'planQuestion' } },
    ];
    const moved = new q.vscode.EventEmitter();
    q.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(plans2, id + '.json'), planDir: () => plans2,
      listConversations: async () => listed.map((c) => Object.assign({}, c)), onDidChangeConversations: moved.event });
    const it = () => q.control.state.status.find((i) => i.id === 'agentPlus.conversations');
    const settle = async (want) => { for (let t = 0; t < 5000 && !(it().shown && it().text.includes(want)); t += 50) await wait(50); return it(); };
    const both = await settle('4 conversations need you');
    eq([both.text, plainOf(both.tooltip), both.command, both.backgroundColor, both.color && both.color.id],
      ['$(comment-discussion) 4 conversations need you',
        '4 conversations need you:\nWaiting for your answer to a question in their plan:\nBeta · 1 question\nEpsilon · 1 question'
        + '\nWaiting for you to approve something or answer:\nAlpha (approve Bash) · 1 question\nGamma',
        'agentPlus.showConversations', undefined, undefined],
      'one entry counts both the conversations with a question in their plan and those waiting for the user, and its hover names each once: '
      + 'Epsilon, waiting on a plan question, under the plan questions, and Alpha, waiting to approve Bash, under the waiting ones');
    eq(q.control.state.views['agentPlus.conversations'].badge, { value: 4, tooltip: '4 conversations need you' },
      'the Conversations view\'s badge counts those same four, Gamma at a permission prompt with no question among them');
    eq(views._parts.needs.items().filter((it) => it.sessionId === 'd').map((it) => it.kind), ['finished'],
      'Delta, stopped with an unread reply, is among those needing the user but is left to its notification, not counted');
    q.control.state.config['agentPlus.conversationsView'] = false;
    q.control.changeConfig(['agentPlus.conversationsView']);
    const off = await settle('4 conversations need you');
    eq([off.text, plainOf(off.tooltip), off.command],
      ['$(comment-discussion) 4 conversations need you', '4 conversations need you:\nWaiting for your answer to a question in their plan:\nBeta · 1 question\nEpsilon · 1 question'
        + '\nWaiting for you to approve something or answer:\nAlpha (approve Bash) · 1 question\nGamma', 'agentPlus.showAttention'],
      'with the Conversations view turned off, it counts the same four from what the windows report, and opens their list');
    q.close();
  }

  /* Sources that give lastUserAt: a question counts only while it is newer than the user's last message. */
  {
    const ws3 = tmp('ws3'), plans3 = tmp('plans3');
    const r = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, debounceMs: 10 } });
    r.vscode.workspace.workspaceFolders = [{ uri: r.vscode.Uri.file(ws3) }];
    const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
    const asked = (id, at, questions = 1) => fs.writeFileSync(path.join(plans3, id + '.json'), JSON.stringify({ nodes: [{ title: 'build', state: 'doing' }]
      .concat(Array.from({ length: questions }, (_, i) => ({ title: `ask ${i + 1}`, state: 'waiting', waitingOn: 'user', question: `Q${i + 1}?`, asked: iso(at) }))) }));
    asked('later', now - 60e3, 2);
    asked('earlier', now - 3 * 86400e3);
    asked('answered', now - 120e3);
    const users = { later: now - 3600e3, earlier: now - 60e3, answered: now - 3600e3 };
    const listed = () => Object.keys(users).map((id, i) => ({ sessionId: id, title: id, cwd: ws3, state: 'idle', activity: 'background', running: true,
      lastActiveAt: now - 1000 * (i + 1), lastUserAt: users[id] }));
    const moved = new r.vscode.EventEmitter();
    r.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(plans3, id + '.json'), planDir: () => plans3,
      listConversations: async () => listed(), onDidChangeConversations: moved.event });
    const it = () => r.control.state.status.find((i) => i.id === 'agentPlus.conversations');
    const tab = () => r.control.state.views['agentPlus.conversations'].badge;
    const settle = async (want) => { for (let t = 0; t < 5000 && !(it().shown && it().text === '$(comment-discussion) ' + want); t += 50) await wait(50); return it(); };
    const two = await settle('2 conversations need you');
    eq([two.text, tab()], ['$(comment-discussion) 2 conversations need you', { value: 2, tooltip: '2 conversations need you' }],
      'a question put after the user\'s last message counts its conversation once in the entry and the badge, however many questions it has; '
      + 'one put before that message does not count');
    users.answered = now - 30e3;
    moved.fire();
    const one = await settle('1 conversation needs you');
    eq([one.text, tab()], ['$(comment-discussion) 1 conversation needs you', { value: 1, tooltip: '1 conversation needs you' }],
      'once the user writes after a question, the question no longer counts, though its row still waits on the user in the plan');
    users.later = now - 10e3;
    moved.fire();
    const none = await settle('Conversations 3');
    eq([none.text, tab()], ['$(comment-discussion) Conversations 3', undefined], 'with every question answered there is no badge');
    r.close();
  }

  /* The entry is painted on every refresh of the notifications, and VS Code sends each assignment on to the renderer. */
  {
    const ws2 = tmp('ws'), plans2 = tmp('plans');
    const r = boot(root, tmp, { viewOptions: { listWaitMs: 40, slowMs: 300, refreshMs: 1e9, openWaitMs: 100, attentionMs: 20, debounceMs: 10 } });
    r.vscode.workspace.workspaceFolders = [{ uri: r.vscode.Uri.file(ws2) }];
    const moved = new r.vscode.EventEmitter();
    const ask = (id) => fs.writeFileSync(path.join(plans2, id + '.json'), JSON.stringify({ nodes: [{ title: 'ask', state: 'waiting', waitingOn: 'user',
      question: 'Which?', asked: new Date().toISOString() }] }));
    let listed = [{ sessionId: 'p', title: 'Pick', cwd: ws2, state: 'idle', running: true, lastActiveAt: Date.now(), lastUserAt: Date.now() - 3600e3 }];
    ask('p');
    r.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', planPath: (id) => path.join(plans2, id + '.json'), planDir: () => plans2,
      listConversations: async () => listed, onDidChangeConversations: moved.event });
    const item = () => r.control.state.status.find((i) => i.id === 'agentPlus.conversations');
    for (let t = 0; t < 5000 && item().text !== '$(comment-discussion) 1 conversation needs you'; t += 20) await wait(20);
    const sets = { text: 0, tooltip: 0, label: 0, command: 0, show: 0, hide: 0, title: 0 };
    const counted = (obj, map) => {
      for (const [prop, key] of Object.entries(map)) {
        let v = obj[prop];
        Object.defineProperty(obj, prop, { get: () => v, set: (x) => { sets[key]++; v = x; }, configurable: true });
      }
    };
    const e = item(), show = e.show, hide = e.hide;
    counted(e, { text: 'text', tooltip: 'tooltip', accessibilityInformation: 'label', command: 'command' });
    e.show = () => { sets.show++; show(); };
    e.hide = () => { sets.hide++; hide(); };
    counted(r.control.state.views['agentPlus.conversations'], { title: 'title' });
    await wait(400);
    const idle = Object.assign({}, sets);
    listed = listed.concat({ sessionId: 'q', title: 'Query', cwd: ws2, state: 'idle', running: true, lastActiveAt: Date.now(), lastUserAt: Date.now() - 3600e3 });
    ask('q');
    moved.fire();
    for (let t = 0; t < 5000 && e.text !== '$(comment-discussion) 2 conversations need you'; t += 20) await wait(20);
    await wait(200);
    eq([idle, sets.text, sets.tooltip, sets.label, sets.command, sets.show, sets.title, e.shown],
      [{ text: 0, tooltip: 0, label: 0, command: 0, show: 0, hide: 0, title: 0 }, 1, 1, 1, 0, 0, 0, true],
      'refreshes that change nothing set nothing on the entry or the view\'s title; a second conversation needing the user sets its text, '
        + 'tooltip and screen reader label once, and the entry stays shown');
    r.close();
  }
};
