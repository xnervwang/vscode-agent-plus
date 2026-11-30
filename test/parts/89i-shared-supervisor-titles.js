// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A supervisor's renames in the shared Python: steward-relay.py --rename checks the title against the conversation's
 * title record before it writes a request, takes --said-at for a rename the user asked for, notes a rename or a
 * suggestion less than 30 minutes after the last one and records the latest in the supervisor's titling record;
 * --suggest-title only records; a rename of another agent's conversation goes to the window with its source; and
 * steward-peek.py says who set a title. A small stand-in for a window answers the requests.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const LEAD = S(1), OBS = S(2), M = S(4), M2 = S(5);
const OSID = 'ses_0123456789abcdefghijklmn';
const O = `opencode-plus:${OSID}`;
const DAY = 24 * 3600 * 1000;

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here, so the supervisor title checks were skipped'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('titles-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) {
    fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
  }
  const config = tmp('titles-config');
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: config };
  const others = tmp('titles-opencode');
  const oplan = path.join(others, `${OSID}.json`);

  const data = tmp('titles-data');
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify({ version: 4,
    stewards: {
      [LEAD]: { manages: [M, M2, O], at: 1, title: 'Release supervisor', names: { [M]: 'Fix the build', [M2]: 'Port the parser', [O]: 'Docs pass' },
        paths: { [O]: oplan } },
      [OBS]: { manages: [M], at: 2, title: 'Night supervisor', names: { [M]: 'Fix the build' } },
    },
    leads: { [M]: { lead: LEAD, term: 2, at: 1, why: 'first' }, [M2]: { lead: LEAD, term: 1, at: 1, why: 'first' },
      [O]: { lead: LEAD, term: 1, at: 1, why: 'first' } } }));
  fs.mkdirSync(path.join(data, 'windows'), { recursive: true });
  fs.writeFileSync(path.join(data, 'windows', `${process.pid}.json`),
    JSON.stringify({ pid: process.pid, at: Date.now(), name: 'Main', folders: [], sessions: [LEAD, OBS, M, M2] }));
  fs.mkdirSync(path.join(data, 'relay'), { recursive: true });
  const record = (plan, by, at, more = {}) => fs.writeFileSync(plan.replace(/\.json$/, '.title.json'),
    JSON.stringify({ format: 1, title: 'Fix the build', by, at, steward: '', ...more }));
  const mPlan = path.join(data, `${M}.json`);
  const oAt = Date.now() - DAY;
  const utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const titling = (s) => { try { return JSON.parse(fs.readFileSync(path.join(data, `${s}.titling.json`), 'utf8')); } catch (_) { return null; } };

  const relay = async (as, args, { input = '', answer } = {}) => {
    const dir = path.join(data, 'relay');
    const kid = cp.spawn(python, ['-B', path.join(hooks, 'steward-relay.py'), ...args, data], { env: { ...env, CLAUDE_CODE_SESSION_ID: as } });
    let out = '', err = '';
    kid.stdout.on('data', (d) => { out += d; });
    kid.stderr.on('data', (d) => { err += d; });
    kid.stdin.end(input);
    const asked = [];
    const timer = setInterval(() => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        let req;
        try { req = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (_) { continue; }
        fs.unlinkSync(path.join(dir, n));
        asked.push(req);
        fs.writeFileSync(path.join(dir, m[1] + '.result.json'), JSON.stringify(answer ? answer(req) : { outcome: 'submitted' }));
      }
    }, 40);
    const code = await new Promise((r) => kid.on('close', r));
    clearInterval(timer);
    return { code, out: out.trim(), err, asked };
  };

  /* Refused before any request: the user's title, a rename within a day, too wide a title, a date. */
  {
    record(mPlan, 'user', Date.now() - 5 * DAY);
    const user = await relay(LEAD, ['--rename', M], { input: 'Port the parser' });
    eq([user.code, user.asked.length, /^Not done: the user named this conversation, so it is renamed only when the user asks for it/.test(user.out),
      user.out.includes(`steward-relay.py --suggest-title ${M}`), user.out.includes(`--rename ${M} --said-at`)], [1, 0, true, true, true],
    '--rename refuses while the user\'s title stands, writing no request, and says to record a suggestion and rename with --said-at once the user agrees');
    record(mPlan, 'supervisor', Date.now() - 3600 * 1000, { steward: LEAD });
    const daily = await relay(LEAD, ['--rename', M], { input: 'Port the parser' });
    eq([daily.code, daily.asked.length, /renamed by a supervisor at .* UTC, and is renamed at most once a day; the next rename can come after \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/.test(daily.out)], [1, 0, true],
      '--rename refuses within a day of the last rename by a supervisor or the conversation, with the earliest next time');
    record(mPlan, 'extension', Date.now() - 60000);
    const wide = await relay(LEAD, ['--rename', M], { input: '修复构建流程里所有平台上的打包问题' });
    const dated = await relay(LEAD, ['--rename', M], { input: 'Release 2026-11-30' });
    eq([wide.code, wide.asked.length, /is 34 wide and the limit is 32.*shorten it to 32 or less\.$/.test(wide.out), dated.code, /has "2026-11-30", a date/.test(dated.out)],
      [1, 0, true, 1, true], '--rename refuses a title wider than 32, saying how much to cut, and one with a date in it');
  }

  /* A supervisor's own rename: no "asked", recorded as its latest; a second within 30 minutes is noted and still done. */
  {
    const first = await relay(LEAD, ['--rename', M], { input: 'Port the parser' });
    const mine = titling(LEAD);
    const again = await relay(LEAD, ['--rename', M], { input: 'Parser port' });
    eq([first.code, first.out, first.asked[0] && [first.asked[0].action, first.asked[0].to, first.asked[0].text, 'asked' in first.asked[0], 'source' in first.asked[0]],
      mine && mine.last && [mine.last.kind, mine.last.key, typeof mine.last.at]],
    [0, 'Renamed.', ['rename', M, 'Port the parser', false, false], ['rename', M, 'number']],
    'a supervisor\'s rename goes to the window without "asked" and becomes the latest in its titling record');
    eq([again.code, again.asked.length, /^Your last rename or title suggestion was under a minute ago\. Within 30 minutes of one, ask the user/.test(again.out),
      /Renamed\.$/.test(again.out)], [0, 1, true, true], 'a second rename within 30 minutes says to ask the user first, and is still done');
  }

  /* A rename the user asked for: --said-at, past the user's title, not noted, not recorded. */
  {
    record(mPlan, 'user', Date.now() - 60000);
    fs.writeFileSync(path.join(data, `${LEAD}.titling.json`), JSON.stringify({ format: 1, last: { at: Date.now() - 5 * 60000, kind: 'rename', key: M2 }, suggested: [] }));
    const said = await relay(LEAD, ['--rename', M, '--said-at', '2026-11-30 08:00:00 UTC'], { input: 'Port the parser',
      answer: () => ({ outcome: 'submitted', said: { at: Date.parse('2026-11-30T08:00:00Z'), text: 'Rename it to Port the parser.' } }) });
    const req = said.asked[0] || {};
    eq([said.code, req.asked, req.saidAt, /Your last rename/.test(said.out),
      said.out.includes('The user\'s message that asked for it: 2026-11-30 08:00:00 UTC, "Rename it to Port the parser."'), titling(LEAD).last.key],
    [0, true, Date.parse('2026-11-30T08:00:00Z'), false, true, M2],
    'with --said-at the rename goes past the user\'s title with "asked" and "saidAt", prints the user\'s message, and is neither noted nor recorded');
    const wide = await relay(LEAD, ['--rename', M, '--said-at', '2026-11-30 08:00:00 UTC'], { input: 'x'.repeat(40) });
    const bad = await relay(LEAD, ['--close', M, '--said-at', '2026-11-30 08:00:00 UTC']);
    const unread = await relay(LEAD, ['--rename', M, '--said-at', 'yesterday'], { input: 'Port the parser' });
    eq([wide.code, /is 40 wide/.test(wide.out), bad.code, unread.code], [1, true, 2, 2],
      'a rename the user asked for is still held to the width; --said-at goes only with --rename and takes a time');
  }

  /* Another agent's conversation: the rename goes to the window with the source; its title record is read where the table recorded its plan. */
  {
    const renamed = await relay(LEAD, ['--rename', O], { input: 'Docs pass, part two' });
    const req = renamed.asked[0] || {};
    record(oplan, 'user', oAt);
    const refused = await relay(LEAD, ['--rename', O], { input: 'Docs pass, part three' });
    const close = await relay(LEAD, ['--close', O]);
    eq([renamed.code, /Renamed\./.test(renamed.out), req.action, req.to, req.source, refused.code, refused.asked.length, /the user named this conversation/.test(refused.out),
      close.code, /can only send plain messages to OpenCode Agent Plus conversations and rename them/.test(close.out)],
    [0, true, 'rename', O, 'opencode-plus', 1, 0, true, 1, true],
    'an OpenCode conversation is renamed through the window with its source, by the same rules; it still cannot be closed from here');
  }

  /* --suggest-title records only. */
  {
    record(mPlan, 'user', Date.now() - DAY, { title: 'Fix the build' });
    fs.writeFileSync(path.join(data, `${LEAD}.titling.json`), JSON.stringify({ format: 1, last: { at: Date.now() - 10 * 60000, kind: 'rename', key: M2 }, suggested: [] }));
    const first = await relay(LEAD, ['--suggest-title', M], { input: 'Port the parser\nThe build is fixed and the work moved to the parser.' });
    const mine = titling(LEAD);
    const s = (mine && mine.suggested) || [];
    eq([first.code, first.asked.length, /^Your last rename or title suggestion was 10 minutes ago/.test(first.out),
      first.out.includes('Not renamed: "Port the parser" is recorded as a suggestion for "Fix the build"'), first.out.includes(`--rename ${M} --said-at`)],
    [0, 0, true, true, true], '--suggest-title renames nothing, notes the last one 10 minutes before, and says to suggest it once and how to rename on a yes');
    eq([s.length, s[0] && [s[0].key, s[0].from, s[0].to, s[0].why], mine && mine.last && [mine.last.kind, mine.last.key]],
      [1, [M, 'Fix the build', 'Port the parser', 'The build is fixed and the work moved to the parser.'], ['suggest', M]],
      'the suggestion and its reason go into the supervisor\'s titling record, and become its latest');
    const again = await relay(LEAD, ['--suggest-title', M], { input: 'Port the parser\nStill the parser.' });
    const noWhy = await relay(LEAD, ['--suggest-title', M], { input: 'Parser work' });
    const stale = await relay(LEAD, ['--suggest-title', M], { input: 'Parser (WIP)\nHalf way.' });
    const observer = await relay(OBS, ['--suggest-title', M], { input: 'Parser work\nThe work moved.' });
    const other = await relay(LEAD, ['--suggest-title', O], { input: 'Docs, second pass\nThe first pass is in.' });
    const same = await relay(LEAD, ['--suggest-title', M], { input: 'Fix the build\nThe title says it.' });
    eq([again.code, /"Port the parser" was suggested here already, at \d{4}-/.test(again.out), noWhy.code, /give the reason/.test(noWhy.out), stale.code,
      /a progress word/.test(stale.out), observer.code, /is led by .*you observe it/.test(observer.out), other.code, titling(LEAD).suggested.length, same.out],
    [1, true, 1, true, 1, true, 1, true, 0, 2, 'Not noted: "Fix the build" is the title already.'],
    'the same title is suggested once; a suggestion needs a reason and passes the word list; an observer suggests nothing; another agent\'s conversation takes one');
  }

  /* steward-peek.py says who set the title. */
  {
    const peek = (key) => (cp.spawnSync(python, ['-B', path.join(hooks, 'steward-peek.py'), key, data], { encoding: 'utf8', env }).stdout || '').split('\n')[0];
    record(mPlan, 'user', Date.parse('2026-11-30T08:00:00Z'));
    const user = peek(M);
    record(mPlan, 'supervisor', Date.now() - 3600 * 1000, { steward: LEAD });
    const sup = peek(M);
    record(mPlan, 'extension', Date.parse('2026-11-30T08:00:00Z'));
    const ext = peek(M);
    const none = peek(M2);
    eq([user, /^title: "Fix the build", set by the supervisor "Release supervisor" \(.+\) at .*; not to be renamed again before .* unless the user asks\.$/.test(sup),
      ext, none, (cp.spawnSync(python, ['-B', path.join(hooks, 'steward-peek.py'), O, data], { encoding: 'utf8', env }).stdout || '').split('\n')[1]],
    ['title: "Fix the build", set by the user at 2026-11-30 08:00 UTC; suggest a change instead of renaming it.', true,
      'title: "Fix the build", set automatically by its agent or extension at 2026-11-30 08:00 UTC.',
      'title: "Port the parser"; who set it is not recorded.', `title: "Fix the build", set by the user at ${utc(oAt)}; suggest a change instead of renaming it.`],
    'steward-peek.py starts with the title and who set it: the user, with a pointer to suggesting instead, a supervisor until when, the agent, or nobody recorded');
  }
};
