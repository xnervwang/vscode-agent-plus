// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The token mode setting and its table (src/token-mode.js), and what Agent Plus does with it (src/token-choice.js).
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const { CODEX, CLAUDE, OPENCODE } = require('../boot');

const MODES = ['interface', 'essential', 'all', 'custom'];
const CODEX_KEYS = ['codexPlus.workPlan', 'codexPlus.tellCodexYourTimeZone', 'codexPlus.conversationBrief', 'codexPlus.wakeUps',
  'codexPlus.detachedEndNotices'];
const CLAUDE_KEYS = ['claudeCodePlus.workPlan', 'claudeCodePlus.tellClaudeYourTimeZone', 'claudeCodePlus.conversationBrief',
  'claudeCodePlus.detachedEndNotices'];
const OPENCODE_KEYS = ['opencodeAgentPlus.workPlan', 'opencodeAgentPlus.tellOpenCodeYourTimeZone', 'opencodeAgentPlus.conversationBrief'];

/* A stand-in VS Code holding only settings, for the pure functions. */
function settings(config = {}) {
  const { vscode, control } = fake.create();
  Object.assign(control.state.config, config);
  return { vscode, control };
}

module.exports = async ({ eq, tmp, root, wait }) => {
  const tm = require(path.join(root, 'src', 'token-mode.js'));
  const choice = require(path.join(root, 'src', 'token-choice.js'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const costs = fs.readFileSync(path.join(root, 'docs', 'token-costs.md'), 'utf8');
  const settingsDoc = fs.readFileSync(path.join(root, 'docs', 'settings.md'), 'utf8');

  /* ── The setting ── */
  {
    const s = pkg.contributes.configuration.properties['agentPlus.tokenMode'] || {};
    eq([s.type, s.scope, s.enum, s.default], ['string', 'application', MODES, 'all'],
      'agentPlus.tokenMode is an application setting with the four modes, All features by default');
    eq([s.enumItemLabels, s.enumDescriptions], [tm.MODES.map((m) => m.label), tm.MODES.map((m) => m.detail)],
      'its labels and descriptions are the ones src/token-mode.js gives the status bar\'s list');
    eq(s.enumItemLabels, ['Interface features', 'Essential features', 'All features', 'Custom'], 'and the labels are the four names agreed on');
    const link = /\]\((https:\/\/github\.com\/xnervwang\/vscode-agent-plus\/blob\/main\/docs\/[\w-]+\.md)\)/.exec(s.markdownDescription || '') || [];
    eq([link[1], choice.TOKEN_COSTS], [choice.TOKEN_COSTS, 'https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/token-costs.md'],
      'its description links to the handbook\'s token chapter, as the first-install notice does');
    const section = /^## What each feature adds$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(costs);
    const table = section ? section[1].split('\n').filter((l) => l.startsWith('|')).join('\n') : '';
    eq(!!table && tm.MODES.every((m) => table.includes(`| ${m.label} |`)), true,
      'the token chapter has a table of what each feature adds, with a column for each of the four modes');
    /* Skill search follows Agent Plus's own setting in every mode but Interface, so its row names that setting instead. */
    const named = [...table.matchAll(/`(\w+Plus\.\w+)`/g)].map((m) => m[1]).filter((k) => !k.startsWith('agentPlus.'));
    eq(named.sort(), tm.SWITCHES.map((sw) => sw.key).sort(), 'whose Custom column names each extension\'s setting for each feature, once');
    const skillRow = table.split('\n').find((l) => l.startsWith('| [Skill search](skill-search.md) |')) || '';
    eq(skillRow.split('|').slice(-5, -1).map((c) => c.trim()), ['Off', '`agentPlus.skillSearch`', '`agentPlus.skillSearch`', '`agentPlus.skillSearch`'],
      'and a row for skill search, off in Interface features and following agentPlus.skillSearch in the other three modes');
    eq(/\| `agentPlus\.tokenMode` \| `all` \|/.test(settingsDoc), true, 'and the settings chapter has a row for it');
    const cmd = pkg.contributes.commands.find((c) => c.command === choice.COMMAND);
    eq([!!cmd, (pkg.contributes.menus.commandPalette.find((c) => c.command === choice.COMMAND) || {}).when],
      [true, '!agentPlus.alone'], 'the command behind the status bar entry is declared and in the palette while something uses this extension');
    const undo = fake.install(fake.create().vscode);
    fake.fresh(root);
    eq(require(path.join(root, 'src', 'host.js')).COMMANDS.includes('chooseTokenMode'), true, 'and registered with the others');
    undo();
  }

  /* ── Skill search ── */
  {
    const s = pkg.contributes.configuration.properties[tm.SKILL_SEARCH] || {};
    eq([tm.SKILL_SEARCH, s.type, s.scope, s.enum, s.default, (s.enumDescriptions || []).length],
      ['agentPlus.skillSearch', 'string', 'application', tm.SKILL_SEARCH_VALUES, tm.SKILL_SEARCH_DEFAULT, 3],
      'agentPlus.skillSearch is an application setting with the values auto, on and off, auto by default, each described');
    eq(/\]\(https:\/\/github\.com\/xnervwang\/vscode-agent-plus\/blob\/main\/docs\/skill-search\.md\)/.test(s.markdownDescription || ''), true,
      'and its description links to the handbook\'s skill search chapter');
    const value = (config) => tm.skillSearchValue(settings(config).vscode);
    eq(MODES.map((mode) => ['auto', 'on', 'off'].map((v) => value({ 'agentPlus.tokenMode': mode, 'agentPlus.skillSearch': v }))),
      [['off', 'off', 'off'], ['auto', 'on', 'off'], ['auto', 'on', 'off'], ['auto', 'on', 'off']],
      'the value written for the plugins is off in Interface features and the setting in every other mode');
    eq([value({}), value({ 'agentPlus.skillSearch': 'always' }), value({ 'agentPlus.skillSearch': null })], ['auto', 'auto', 'auto'],
      'nothing set is auto, and so is a value the setting does not have');
    const changed = (keys) => tm.affectsSkillSearch({ affectsConfiguration: (k) => keys.includes(k) });
    eq([changed(['agentPlus.skillSearch']), changed(['agentPlus.tokenMode']), changed(['agentPlus.workPlanView'])], [true, true, false],
      'a change to the setting or to the token mode calls for config.json to be written again, a change to another setting does not');
    eq(/\| `agentPlus\.skillSearch` \| `auto` \|/.test(settingsDoc), true, 'and the settings chapter has a row for it');
  }

  /* ── What each mode turns on ── */
  {
    const want = {
      interface: [false, false, false, false, false],
      essential: [true, true, false, false, false],
      all: [true, true, true, true, true],
    };
    /* Claude Code Plus's features are the first three of Codex Plus's and the last one. */
    const claudeWant = (w) => [...w.slice(0, 3), w[w.length - 1]];
    for (const mode of ['interface', 'essential', 'all']) {
      const { vscode } = settings({ 'agentPlus.tokenMode': mode,
        ...Object.fromEntries([...CODEX_KEYS, ...OPENCODE_KEYS].map((k) => [k, mode === 'all' ? false : true])) });
      eq(CODEX_KEYS.map((k) => tm.effective(vscode, k)), want[mode], `${mode}: the five Codex Plus features run as the table says, whatever their own settings are`);
      eq(CLAUDE_KEYS.map((k) => tm.effective(vscode, k)), claudeWant(want[mode]), `${mode}: and Claude Code Plus's four`);
      eq(OPENCODE_KEYS.map((k) => tm.effective(vscode, k)), want[mode].slice(0, 3), `${mode}: and OpenCode Agent Plus's three, the work plan, the time-zone note and the brief`);
    }
    const custom = { 'codexPlus.workPlan': false, 'codexPlus.tellCodexYourTimeZone': true, 'codexPlus.wakeUps': false, 'claudeCodePlus.conversationBrief': false,
      'opencodeAgentPlus.conversationBrief': false };
    const { vscode, control } = settings({ 'agentPlus.tokenMode': 'custom', ...custom });
    eq(CODEX_KEYS.map((k) => tm.effective(vscode, k)), [false, true, true, false, true], 'custom: each feature follows its own setting, one not set being on');
    eq(CLAUDE_KEYS.map((k) => tm.effective(vscode, k)), [true, true, false, true], 'custom: Claude Code Plus\'s too');
    eq(OPENCODE_KEYS.map((k) => tm.effective(vscode, k)), [true, true, false], 'custom: and OpenCode Agent Plus\'s');
    const nulls = settings({ 'agentPlus.tokenMode': 'custom', 'codexPlus.workPlan': null, 'claudeCodePlus.conversationBrief': null }).vscode;
    eq([tm.effective(nulls, 'codexPlus.workPlan'), tm.effective(nulls, 'claudeCodePlus.conversationBrief')], [true, true],
      'custom: a setting stored as null, which only a hand edit or another extension writes, is read as its default');
    for (const mode of ['interface', 'essential', 'all', 'custom']) control.state.config['agentPlus.tokenMode'] = mode;
    eq([CODEX_KEYS.map((k) => tm.effective(vscode, k)), Object.fromEntries(Object.keys(custom).map((k) => [k, control.state.config[k]]))],
      [[false, true, true, false, true], custom], 'switching to the other modes and back to Custom finds every setting as it was');
    eq([tm.modeNow(settings().vscode), tm.modeNow(settings({ 'agentPlus.tokenMode': 'max' }).vscode)], ['all', 'all'],
      'nothing set is All features, and so is a value no mode has');
    eq(MODES.map((m) => tm.unloadsPlugin(m)), [true, false, false, false], 'only Interface features takes the work plan plugin out of the agent');
    eq(tm.SWITCHES.map((s) => s.key).sort(), [...CLAUDE_KEYS, ...CODEX_KEYS, ...OPENCODE_KEYS].sort(),
      'the settings an earlier install is checked for are the twelve of the three extensions');
    eq(tm.SWITCHES.filter((s) => s.extension === 'xnervwang.opencode-agent-plus').map((s) => s.feature), ['workPlan', 'timeZone', 'conversationBrief'],
      'OpenCode Agent Plus has only the work plan, the time-zone note and the brief: no wake-ups or detached-command notices');
    eq(tm.SWITCHES.every((s) => s.default === true), true, 'each of them on by default');
  }

  /* ── The notice for a setting changed outside Custom ── */
  {
    const { vscode, control } = settings({ 'agentPlus.tokenMode': 'essential' });
    const sub = tm.warnOutsideCustom(vscode, CODEX_KEYS, { who: 'Codex Plus' });
    control.answer('codexPlus.conversationBrief', tm.SWITCH_BUTTON);
    control.state.config['codexPlus.conversationBrief'] = false;
    control.changeConfig(['codexPlus.conversationBrief']);
    control.changeConfig(['codexPlus.conversationBrief']);
    await wait(5);
    eq(control.state.said.map((s) => [s.message, s.buttons]), [[
      'Codex Plus: the token mode is Essential features, so codexPlus.conversationBrief has no effect until the mode is Custom.', ['Switch to Custom']]],
    'outside Custom, changing a feature\'s setting says once in this window which mode is in effect, with a button');
    eq(control.state.configWrites, [['agentPlus.tokenMode', 'custom']], 'and the button switches the mode to Custom');
    control.changeConfig(['codexPlus.wakeUps']);
    await wait(5);
    eq(control.state.said.length, 1, 'in Custom it says nothing');
    control.state.config['agentPlus.tokenMode'] = 'all';
    control.changeConfig(['codexPlus.wakeUps']);
    control.changeConfig(['agentPlus.tokenMode']);
    await wait(5);
    eq(control.state.said.map((s) => s.message.includes('codexPlus.wakeUps')), [false, true], 'another setting is told about once of its own; the mode itself is not');
    sub.dispose();
  }

  /* ── The first install ── */
  /* test/boot.js passes no tokenMode, so these start the host with one, as extension.js does. */
  const host = (over = {}) => {
    const { vscode, control } = fake.create({ trusted: over.trusted !== false });
    const undo = fake.install(vscode);
    fake.fresh(root);
    control.state.extensions = [{ id: 'xnervwang.agent-plus', packageJSON: { name: 'agent-plus', version: pkg.version } }]
      .concat(over.extensions || [CODEX()]);
    Object.assign(control.state.config, over.config || {});
    if (over.answers) for (const [m, p] of over.answers) control.answer(m, p);
    const subs = [];
    const memento = over.memento || fake.memento();
    const context = { subscriptions: subs, globalState: memento, workspaceState: fake.memento(), globalStorageUri: vscode.Uri.file(tmp('storage')),
      extensionPath: root };
    const hostMod = require(path.join(root, 'src', 'host.js'));
    const api = hostMod.start(context, { appendLine: (l) => control.state.log.push(l) }, { noticeDelayMs: 0, home: over.home || tmp('shared'),
      tokenMode: require(path.join(root, 'src', 'token-choice.js')).create });
    return { vscode, control, memento, api, close() { for (const d of subs.splice(0)) { try { d.dispose(); } catch (_) { /* gone */ } } undo(); } };
  };

  {
    const home = tmp('shared-first');
    const a = host({ home, answers: [[choice.ASK_HEAD, choice.CHOOSE]] });
    a.control.state.onQuickPick = (qp) => qp.accept(qp.items.find((i) => i.mode === 'essential'));
    eq(a.memento.get(choice.START_KEY), 'new', 'a first install is recorded as one at once, before anything else writes to globalState');
    await wait(20);
    const asked = a.control.state.said.filter((s) => s.message.startsWith(choice.ASK_HEAD));
    eq(asked.map((s) => s.message), [choice.askText(['Codex Plus'])], 'the notice names the installed extension that uses Agent Plus');
    eq([choice.askText(['Claude Code Plus', 'Codex Plus', 'OpenCode Agent Plus']).includes('Choose which Claude Code Plus, Codex Plus and OpenCode Agent Plus features run.'),
      choice.askText([]).includes('Choose which Agent Plus features run.')], [true, true], 'and lists several, or says Agent Plus when the list is empty');
    eq(asked.map((s) => s.buttons), [[choice.CHOOSE, 'Learn More']],
      'a first install asks for a mode once, with one button for the list of modes, since five would be cut short, and one for the handbook');
    eq([a.control.state.configWrites, a.memento.get(choice.START_KEY)], [[['agentPlus.tokenMode', 'essential']], 'asked'],
      'the mode picked is written to the user settings, and the notice is not owed any more');
    a.close();
    const again = host({ home, memento: a.memento });
    await wait(20);
    eq(again.control.state.said.filter((s) => s.message.startsWith(choice.ASK_HEAD)).length, 0, 'the next start does not ask again');
    again.close();
  }
  {
    const a = host({ answers: [[choice.ASK_HEAD, 'Learn More']] });
    await wait(20);
    eq([a.control.state.external, a.control.state.configWrites], [[choice.TOKEN_COSTS], []], 'Learn More opens the handbook\'s token chapter and changes nothing');
    a.close();
    const custom = host({ answers: [[choice.ASK_HEAD, choice.CHOOSE]] });
    custom.control.state.onQuickPick = (qp) => qp.accept(qp.items.find((i) => i.mode === 'custom'));
    await wait(20);
    eq([custom.control.state.configWrites, custom.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings')],
      [[['agentPlus.tokenMode', 'custom']], [['workbench.action.openSettings', '@id:codexPlus.workPlan,codexPlus.tellCodexYourTimeZone,'
        + 'codexPlus.conversationBrief,codexPlus.wakeUps,codexPlus.detachedEndNotices']]],
      'Custom from the notice opens the Settings editor on the feature settings of Codex Plus, the one extension installed');
    custom.close();
    const b = host({});
    await wait(20);
    eq([b.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), b.control.state.configWrites, b.memento.get(choice.START_KEY)],
      [true, [], 'asked'], 'closing the notice leaves the mode at its default, and it is not asked again');
    b.close();
    const listed = host({ answers: [[choice.ASK_HEAD, choice.CHOOSE]] });
    listed.control.state.onQuickPick = (qp) => qp.hide();
    await wait(20);
    eq([listed.control.state.quickPicks.length, listed.control.state.configWrites], [1, []], 'closing the list it opens changes nothing either');
    eq(listed.control.state.quickPicks[0].placeholder, 'What Codex Plus may add to the agent\'s context', 'the list says which installed extension adds to the context');
    listed.close();
  }
  {
    const home = tmp('shared-two');
    const a = host({ home }), b = host({ home });
    await wait(20);
    eq([a, b].map((w) => w.control.state.said.filter((s) => s.message.startsWith(choice.ASK_HEAD)).length), [1, 0],
      'of two windows of one client that start together, one asks');
    a.close(); b.close();
  }
  {
    const alone = host({ extensions: [] });
    await wait(20);
    eq([alone.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), alone.memento.get(choice.START_KEY)], [false, 'new'],
      'with nothing that uses this extension, nothing is asked yet');
    alone.control.state.extensions.push(CLAUDE());
    alone.control.fireExtensions();
    await wait(20);
    eq(alone.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), true, 'and it asks once an extension that uses it is installed');
    alone.close();
    const untrusted = host({ trusted: false });
    await wait(20);
    eq(untrusted.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), false, 'an untrusted window does not ask');
    untrusted.control.grantTrust();
    await wait(20);
    eq(untrusted.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), true, 'until the workspace is trusted');
    untrusted.close();
  }

  /* ── An earlier install ── */
  const earlier = (extra = {}) => { const m = fake.memento(); m.update('agentPlus.hadDependents', true); for (const [k, v] of Object.entries(extra)) m.update(k, v); return m; };
  {
    const a = host({ memento: earlier(), config: { 'codexPlus.conversationBrief': false, 'claudeCodePlus.workPlan': true } });
    await wait(20);
    eq([a.control.state.said.some((s) => s.message.startsWith(choice.ASK_HEAD)), a.control.state.configWrites, a.memento.get(choice.START_KEY)],
      [false, [['agentPlus.tokenMode', 'custom']], 'migrated'],
      'an earlier install is not asked; a feature setting changed from its default makes the mode Custom, once');
    eq(a.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings'), [], 'without opening the Settings editor');
    a.close();
    const b = host({ memento: a.memento, config: { 'codexPlus.wakeUps': false } });
    await wait(20);
    eq(b.control.state.configWrites, [], 'and the next start does not look again');
    b.close();
    const oc = host({ memento: earlier(), extensions: [OPENCODE()], config: { 'opencodeAgentPlus.conversationBrief': false } });
    await wait(20);
    eq(oc.control.state.configWrites, [['agentPlus.tokenMode', 'custom']], 'so does one of OpenCode Agent Plus\'s');
    oc.close();
  }
  {
    const a = host({ memento: earlier({ 'agentPlus.oldSettingsAdopted': true }), config: { 'codexPlus.conversationBrief': true } });
    await wait(20);
    eq([a.control.state.configWrites, a.memento.get(choice.START_KEY), a.control.state.said.length], [[], 'migrated', 0],
      'with every feature setting at its default, or set to it, nothing is written');
    a.close();
    const chosen = host({ memento: earlier(), config: { 'codexPlus.wakeUps': false, 'agentPlus.tokenMode': 'essential' } });
    await wait(20);
    eq(chosen.control.state.configWrites, [], 'a mode already chosen is left as it is');
    chosen.close();
    const m = fake.memento();
    m.update('agentPlus.timeZone', 'Europe/Paris');
    const anyKey = host({ memento: m, config: { 'claudeCodePlus.conversationBrief': false } });
    await wait(20);
    eq([anyKey.control.state.configWrites, anyKey.control.state.said.length], [[['agentPlus.tokenMode', 'custom']], 0],
      'any key an earlier version left counts as an earlier install');
    anyKey.close();
    const untrusted = host({ trusted: false, memento: earlier(), config: { 'codexPlus.conversationBrief': false } });
    await wait(20);
    eq(untrusted.control.state.configWrites, [], 'an untrusted window writes nothing');
    untrusted.control.grantTrust();
    await wait(20);
    eq(untrusted.control.state.configWrites, [['agentPlus.tokenMode', 'custom']], 'until the workspace is trusted');
    untrusted.close();
  }
  {
    const noKeys = fake.memento();
    noKeys.update('agentPlus.hadDependents', true);
    delete noKeys.keys;
    const a = host({ memento: noKeys, config: { 'codexPlus.workPlan': false } });
    await wait(20);
    eq(a.control.state.configWrites, [['agentPlus.tokenMode', 'custom']], 'a memento that cannot list its keys is asked for the keys earlier versions wrote');
    a.close();
  }

  /* ── The status bar entry and its list ── */
  {
    const a = host({ memento: earlier(), extensions: [CODEX(), CLAUDE()] });
    await wait(20);
    const item = a.control.state.status.find((s) => s.id === 'agentPlus.tokenMode');
    eq([!!item, item && item.shown, item && item.text, item && item.command], [true, true, '$(dashboard) All', 'agentPlus.chooseTokenMode'],
      'the status bar entry shows the mode\'s short name and opens the list');
    eq(item.tooltip.split('\n'), ['Token mode: All features',
      'Adds to the agent\'s context: work plan, time-zone note, conversation brief, wake-ups, notices when a detached command stops, image note, supervisor note, skill search (auto)',
      'What the extensions show in VS Code costs no tokens.', 'Click to choose another mode.'],
    'its hover says what the mode adds to the agent\'s context, and that the rest costs nothing');
    const texts = {};
    for (const mode of MODES) {
      a.control.state.config['agentPlus.tokenMode'] = mode;
      a.control.changeConfig(['agentPlus.tokenMode']);
      texts[mode] = [item.text, item.tooltip.split('\n')[1], item.tooltip.split('\n')[2]];
    }
    eq(texts, {
      interface: ['$(dashboard) Interface', 'Adds to the agent\'s context: nothing', 'Left out: work plan, time-zone note, conversation brief, wake-ups, notices when a detached command stops, image note, supervisor note, skill search'],
      essential: ['$(dashboard) Essential', 'Adds to the agent\'s context: work plan, time-zone note, image note, supervisor note, skill search (auto)', 'Left out: conversation brief, wake-ups, notices when a detached command stops'],
      all: ['$(dashboard) All', 'Adds to the agent\'s context: work plan, time-zone note, conversation brief, wake-ups, notices when a detached command stops, image note, supervisor note, skill search (auto)', 'What the extensions show in VS Code costs no tokens.'],
      custom: ['$(dashboard) Custom', 'Adds to the agent\'s context: work plan, time-zone note, conversation brief, wake-ups, notices when a detached command stops, image note, supervisor note, skill search (auto)', 'What the extensions show in VS Code costs no tokens.'],
    }, 'each mode is drawn as soon as it is chosen');
    a.control.state.config['claudeCodePlus.conversationBrief'] = false;
    a.control.state.config['codexPlus.wakeUps'] = false;
    a.control.changeConfig(['codexPlus.wakeUps']);
    eq(item.tooltip.split('\n').slice(1, 3), ['Adds to the agent\'s context: work plan, time-zone note, conversation brief (Codex Plus), notices when a detached command stops, image note, supervisor note, skill search (auto)',
      'Left out: conversation brief (Claude Code Plus), wake-ups'], 'in Custom it follows each extension\'s own settings, naming the extension where they differ');
    a.control.state.config['agentPlus.tokenMode'] = 'essential';
    a.control.changeConfig(['agentPlus.tokenMode']);

    let shown = null;
    a.control.state.onQuickPick = (qp) => { shown = { title: qp.title, items: qp.items.map((i) => ({ label: i.label, description: i.description, detail: i.detail })),
      active: qp.activeItems.map((i) => i.mode) }; qp.accept(qp.items[0]); };
    const picked = await a.control.state.handlers['agentPlus.chooseTokenMode']();
    eq(shown && shown.items, [
      { label: 'Interface features', description: 'no tokens', detail: 'Adds nothing to the agent\'s context, and unloads the work plan plugin.' },
      { label: 'Essential features', description: '$(check) current', detail: 'Adds the work plan and the time-zone, image and supervisor notes.' },
      { label: 'All features', description: 'default', detail: 'Essential, plus the brief, wake-ups and detached-command notices.' },
      { label: 'Custom', description: '', detail: 'Each feature follows its own setting; all are on until you turn one off.' },
    ], 'the list has the four modes, the one in effect ticked in its description, each with a short mark and a line saying what it adds');
    eq([shown.items.some((i) => i.label.includes('$(')), Math.max(...shown.items.map((i) => i.detail.length)) <= 72], [false, true],
      'no name has an icon before it, which would push it out of line with the line under it, and each of those lines fits on one');
    eq(choice.pickItems('all').map((i) => i.description), ['no tokens', '', 'default · $(check) current', ''], 'the tick sits beside a short mark');
    eq(tm.MODES.map((m) => m.detail), pkg.contributes.configuration.properties['agentPlus.tokenMode'].enumDescriptions,
      'and that line is the setting\'s description in the Settings editor');
    eq([shown.active, picked, a.control.state.configWrites], [['essential'], 'interface', [['agentPlus.tokenMode', 'interface']]],
      'it opens on the mode in effect, and picking another writes it');
    eq(a.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings'), [], 'and opens no settings');
    a.control.state.onQuickPick = (qp) => qp.hide();
    eq([await a.control.state.handlers['agentPlus.chooseTokenMode'](), a.control.state.configWrites.length], ['', 1], 'closing the list changes nothing');
    const query = '@id:claudeCodePlus.workPlan,claudeCodePlus.tellClaudeYourTimeZone,claudeCodePlus.conversationBrief,'
      + 'claudeCodePlus.detachedEndNotices,'
      + 'codexPlus.workPlan,codexPlus.tellCodexYourTimeZone,codexPlus.conversationBrief,codexPlus.wakeUps,codexPlus.detachedEndNotices';
    for (const pass of [1, 2]) {
      a.control.state.onQuickPick = (qp) => qp.accept(qp.items.find((i) => i.mode === 'custom'));
      await a.control.state.handlers['agentPlus.chooseTokenMode']();
      eq([a.control.state.config['agentPlus.tokenMode'], a.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings').length,
        (a.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings').pop() || [])[1]], ['custom', pass, query],
      pass === 1 ? 'picking Custom opens the Settings editor on the feature settings of the extensions installed'
        : 'and so does picking it again while it is the mode');
    }
    a.control.state.config['agentPlus.tokenMode'] = 'essential';
    const lines = await a.control.state.handlers['agentPlus.showStatus']();
    eq(lines.filter((l) => l.startsWith('Token mode:')), ['Token mode: Essential features (agentPlus.tokenMode); adds to the agent\'s context: work plan, time-zone note, image note, supervisor note, skill search (auto)'],
      'Show Status says the mode and what it adds');
    a.close();
    eq(item.disposed, true, 'the entry goes with the window');
  }
  {
    const a = host({ memento: earlier(), extensions: [CLAUDE()] });
    await wait(20);
    const item = a.control.state.status.find((s) => s.id === 'agentPlus.tokenMode');
    eq(item.tooltip.split('\n')[1], 'Adds to the agent\'s context: work plan, time-zone note, conversation brief, notices when a detached command stops, image note, supervisor note, skill search (auto)', 'with only Claude Code Plus installed, only its features are listed');
    a.close();
    const oc = host({ memento: earlier(), extensions: [OPENCODE()] });
    await wait(20);
    eq(oc.control.state.status.find((s) => s.id === 'agentPlus.tokenMode').tooltip.split('\n')[1], 'Adds to the agent\'s context: work plan, time-zone note, conversation brief, image note, supervisor note, skill search (auto)',
      'with only OpenCode Agent Plus installed, only its three are listed');
    oc.control.state.onQuickPick = (qp) => qp.accept(qp.items.find((i) => i.mode === 'custom'));
    await oc.control.state.handlers['agentPlus.chooseTokenMode']();
    eq(oc.control.state.commands.filter((c) => c[0] === 'workbench.action.openSettings'), [['workbench.action.openSettings', '@id:opencodeAgentPlus.workPlan,opencodeAgentPlus.tellOpenCodeYourTimeZone,opencodeAgentPlus.conversationBrief']],
      'and picking Custom opens the Settings editor on those three settings');
    oc.close();
    const both = host({ memento: earlier(), extensions: [CODEX(), OPENCODE()], config: { 'agentPlus.tokenMode': 'custom', 'opencodeAgentPlus.workPlan': false } });
    await wait(20);
    eq(both.control.state.status.find((s) => s.id === 'agentPlus.tokenMode').tooltip.split('\n').slice(1, 3), [
      'Adds to the agent\'s context: work plan (Codex Plus), time-zone note, conversation brief, wake-ups, notices when a detached command stops, image note, supervisor note, skill search (auto)',
      'Left out: work plan (OpenCode Agent Plus)'], 'an extension not offered when this one is alone is named as its manifest names it');
    both.close();
    const searching = host({ memento: earlier(), extensions: [CLAUDE()] });
    await wait(20);
    const sItem = searching.control.state.status.find((s) => s.id === 'agentPlus.tokenMode');
    const lastOf = () => sItem.tooltip.split('\n').slice(1, 3).join(' | ');
    const said = {};
    for (const v of ['on', 'off', 'auto']) {
      searching.control.state.config['agentPlus.skillSearch'] = v;
      searching.control.changeConfig(['agentPlus.skillSearch']);
      said[v] = lastOf();
    }
    eq([/supervisor note, skill search \|/.test(said.on), /Left out: skill search$/.test(said.off), /skill search \(auto\) \|/.test(said.auto)], [true, true, true],
      'skill search ends the list: added when on, left out when off, and marked (auto) when it depends on the conversation; the hover is drawn again when the setting changes');
    searching.close();
    const alone = host({ memento: earlier(), extensions: [] });
    await wait(20);
    eq(alone.control.state.status.find((s) => s.id === 'agentPlus.tokenMode').shown, false, 'with nothing that uses this extension the entry is hidden, as the views are');
    alone.close();
  }

  /* ── extension.js starts it ── */
  {
    const { vscode } = fake.create();
    const undo = fake.install(vscode);
    fake.fresh(root);
    const hostPath = require.resolve(path.join(root, 'src', 'host.js'));
    const real = require(hostPath);
    let given = null;
    require.cache[hostPath].exports = Object.assign({}, real, { start: (ctx, log, opts) => { given = opts; return real.unavailable(new Error('stub')); } });
    require(path.join(root, 'extension.js')).activate({ subscriptions: [], globalState: fake.memento(), workspaceState: fake.memento() });
    eq(!!given && given.tokenMode === require(path.join(root, 'src', 'token-choice.js')).create, true, 'extension.js passes the token mode to the host');
    delete require.cache[hostPath];
    undo();
  }
};
