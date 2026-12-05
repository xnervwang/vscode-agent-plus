// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The rules for a new title in the shared Python (plan_common.check_title and what it reads), and retitle.py --asked
 * and --suggest. A title record beside the plan says who set the current title; a stand-in host in the same Python
 * process claims and answers retitle requests, as docs/protocol.md "Retitle requests" says a window does.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
/* Each is refused: these go stale and cannot be part of the work's name. */
const STALE = ['Release 2026-11-30', '修复构建 2026/1/5', '修复2026-11-30', '11月30日发布', '2026年11月计划', 'Notes for Nov 30', 'Plan 3rd March',
  'Parser rewrite 50%', 'Indexer ９０％', 'WIP parser', 'Parser (done)', '【进行中】修复构建', '修复构建（已完成）', 'Fix the build - done',
  'Done: fix build', 'Fix build — finished', '修复构建：已完成', 'Parser rewrite | in progress', '[completed] Parser', 'Parser (3/5)',
  'Step 2 of 5: parser', '✅ Parser', '百分之五十的测试'];
/* Kept: here the same words name the work. */
const KEPT = ['Show done rows', '隐藏已完成', '已完成的行归档', 'Rows in progress get a timer', 'Get it done', 'Make it work in May',
  'Parser v2.1.3', 'PG 18-19 upgrade', 'JetBrains 2024.1 plugin', 'Mark as done/undone', 'Follow-up done right', 'Sign-off flow',
  'Complete rewrite of the parser', 'Done button styling', 'Q4 roadmap', '进行中的行显示计时', 'Fix 3/4 layout', 'Top 10 tasks',
  'May 2x speed', 'TODO: cache', 'Unblocked queue', 'Pending requests', 'Fix build — blocked', 'may 5 retries', 'Plan for 2026-11',
  'Parser 3/5 split'];
const YEARS = [['Release 2099-12-31', true], ['Backfill from 1900-1-1', true], ['Excel epoch 1899-12-30', false],
  ['Sentinel 2100-01-01 rows', false], ['Ticket 12026-11-30', false], ['Ver 2024.1.2 bump', false]];

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the title rules were not run'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('title-rules-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  fs.copyFileSync(path.join(shared, 'claude', 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
  const base = tmp('title-rules-data');
  const script = `
import json, os, subprocess, sys, threading, time
hooks, base, sid = sys.argv[1], sys.argv[2], sys.argv[3]
stale, kept = json.loads(sys.argv[4]), json.loads(sys.argv[5])
sys.path.insert(0, hooks)
import plan_common as C
compiled_at_import = C.STALE is not None
plan = os.path.join(base, sid + '.json')
folder = os.path.join(base, C.RETITLE_DIR)
now = 1764500000000
DAY = C.TITLE_EVERY * 1000

def record(by, at, title='Fix the build', **more):
    path = plan[:-5] + '.title.json'
    if by is None:
        if os.path.exists(path):
            os.remove(path)
        return
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(dict({'format': 1, 'title': title, 'by': by, 'at': at, 'steward': ''}, **more), fh)

def check(title, asked=False):
    return C.check_title(sid, title, base, asked, now_ms=now)

out = {}
out['stale'] = [t for t in stale if not C.stale_in(t) or not check(t)]
out['compiled'] = [compiled_at_import, C.STALE is not None]
out['kept'] = [[t, C.stale_in(t)] for t in kept if C.stale_in(t) or check(t)]
out['staleAsked'] = [t for t in stale if C.title_fault(t, asked=True)]
out['staleSays'] = check('Release 2026-11-30')
out['percentSays'] = [check('Parser rewrite 50%'), check('Indexer 12.5% faster')]
out['width'] = [check('x' * 32), check('x' * 33), check('中' * 16), check('中' * 17, asked=True), check('  Fix   the   build  ')]
record('user', now - 5 * DAY)
out['user'] = [check('Port the parser'), check('Port the parser', asked=True)]
record('self', now - 3600 * 1000)
out['self'] = [check('Port the parser'), check('Port the parser', asked=True), C.utc_minute(now - 3600 * 1000), C.utc_minute(now - 3600 * 1000 + DAY)]
record('supervisor', now - DAY + 60000, steward='bbbbbbbb-cccc-dddd-eeee-ffffffffffff')
out['supervisor'] = check('Port the parser')
record('self', now - DAY)
out['dayOld'] = check('Port the parser')
record('extension', now - 60000)
out['extension'] = check('Port the parser')
record('someone', now - 60000)
out['unknownBy'] = [C.read_title(plan)['by'], bool(check('Port the parser'))]
with open(plan[:-5] + '.title.json', 'w') as fh:
    fh.write('{"format": 1, "title": "half')
out['unreadable'] = [C.read_title(plan), check('Port the parser')]
record(None, 0)
out['none'] = check('Port the parser')

def host(answer, seen):
    end = time.time() + 20
    while time.time() < end:
        names = os.listdir(folder) if os.path.isdir(folder) else []
        req = [n for n in names if n.endswith('.json') and not n.endswith('.result.json') and C.RETITLE_KEY.match(n[:-5])]
        if req:
            key = req[0][:-5]
            claimed = os.path.join(folder, key + '.claimed')
            os.rename(os.path.join(folder, req[0]), claimed)
            with open(claimed, encoding='utf-8') as fh:
                seen.append(json.load(fh))
            C.write_atomic(os.path.join(folder, key + '.result.json'), json.dumps(dict(answer, format=1, key=key, at=1)))
            os.remove(claimed)
            return
        time.sleep(0.05)

def retitle(args, text, answer=None):
    seen = []
    t = threading.Thread(target=host, args=(answer, seen))
    if answer:
        t.start()
    env = dict(os.environ, CLAUDE_CODE_SESSION_ID=sid)
    r = subprocess.run([sys.executable, '-B', os.path.join(hooks, 'retitle.py')] + args + [base], input=text.encode('utf-8'),
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, timeout=60)
    if answer:
        t.join()
    return [r.returncode, r.stdout.decode('utf-8').strip(), seen[0] if seen else None]

record('user', int(time.time() * 1000) - 5 * DAY)
out['cmdUser'] = retitle([], 'Port the parser')
done = {'outcome': 'done', 'reason': '', 'title': 'Port the parser'}
got = retitle(['--asked'], 'Port the parser', done)
out['cmdAsked'] = [got[0], got[2] and got[2].get('asked')]
out['cmdBoth'] = retitle(['--asked', '--suggest'], 'x')[:2]
titling = plan[:-5] + '.titling.json'
out['cmdSuggest'] = retitle(['--suggest'], 'Port the parser\\nThe work moved from the build to the parser.')[:2]
with open(titling, encoding='utf-8') as fh:
    out['titling'] = json.load(fh)
out['cmdAgain'] = retitle(['--suggest'], '  Port   the parser \\nSame title, another reason.')[:2]
out['cmdNoWhy'] = retitle(['--suggest'], 'Something else')[:2]
out['cmdStale'] = retitle(['--suggest'], 'Parser 50%\\nHalf done.')[:2]
out['cmdSame'] = retitle(['--suggest'], 'Fix the build\\nIt already says it.')[:2]
with open(titling, encoding='utf-8') as fh:
    out['titlingAfter'] = len(json.load(fh)['suggested'])

other = os.path.join(base, 'cccccccc-0000-4000-8000-cccccccccccc.json')
out['noteFirst'] = C.note_suggestion(other, 'k1', 'Old', 'New', 'why', now_ms=now)
out['noteSame'] = C.note_suggestion(other, 'k1', 'Old', ' New ', 'other why', now_ms=now + 1)
out['noteOtherKey'] = C.note_suggestion(other, 'k2', 'Old', 'New', 'why', now_ms=now + 2)
C.note_renamed(other, 'k3', now_ms=now + 3)
out['noted'] = C.read_titling(other)
out['recent'] = [C.recent_titling(other, now_ms=now + 3 + 12 * 60000), C.recent_titling(other, now_ms=now + 3 + 30 * 60000)]
out['years'] = [[t, C.stale_in(t) is not None] for t in ${JSON.stringify(YEARS.map(([t]) => t))}]
print(json.dumps(out, ensure_ascii=False))
`;
  const r = cp.spawnSync(python, ['-B', '-c', script, hooks, base, SID, JSON.stringify(STALE), JSON.stringify(KEPT)],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  let got = {};
  try { got = JSON.parse(r.stdout); } catch (_) { got = { status: r.status, err: (r.stderr || '').slice(-800) }; }
  const WIDE = (w) => `the title is ${w} wide, over the limit of 32; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1`;

  eq(got.compiled, [false, true], 'the stale-title patterns are compiled by the first stale_in call, not when plan_common is imported');
  eq(got.stale, [], 'a date, a percentage, or a word about progress in brackets or set off by a colon, a dash or a bar is refused');
  eq(got.kept, [], 'titles that use these words in other places are kept: inside the title, after a space, or in a version or a range');
  eq(got.years, YEARS, 'a numeric date is refused only when its year is from 1900 to 2099 and its parts are not joined by dots');
  eq(got.staleAsked, [], 'the word list does not apply to a rename the user asked for');
  eq(got.staleSays, 'the title has "2026-11-30", a date, which goes stale; name the work instead', 'a stale part is named in the refusal');
  eq(got.percentSays, ['the title has "50%", a percentage, which goes stale; name the work instead',
    'the title has "12.5%", a percentage, which goes stale; name the work instead'], 'the refusal quotes the whole percentage, decimals included');
  eq(got.width, [null, WIDE(33), null, WIDE(34), null],
    'a title wider than 32 is refused with its width, also when the user asked; a CJK character counts 2 and a run of white space 1');
  eq(got.user, ['the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead', null],
    'while the user\'s title stands, a rename is refused and the refusal says to suggest a title instead; one the user asked for goes ahead');
  eq(got.self && got.self.slice(0, 2), [`it renamed itself at ${got.self && got.self[2]}; unless the user asks for a new title, it can be renamed again after ${got.self && got.self[3]}`, null],
    'within a day of the conversation\'s own rename another is refused, with the earliest time for the next one, unless the user asked');
  eq([/^a supervisor renamed it at .*; unless the user asks for a new title, it can be renamed again after /.test(got.supervisor || ''), got.dayOld, got.extension], [true, null, null],
    'a supervisor\'s rename holds for a day as well; after a full day, or after a title the agent or extension set, a rename goes ahead');
  eq([got.unknownBy, got.unreadable, got.none], [['user', true], [null, null], null],
    'a record with an unknown "by" reads as the user\'s; a record that does not parse, or no record, refuses nothing');

  eq(got.cmdUser && [got.cmdUser[0], got.cmdUser[2]], [1, null], 'retitle.py writes no request while the user\'s title stands');
  eq(got.cmdUser && /retitle\.py --suggest/.test(got.cmdUser[1]), true, 'and says to note a suggestion with --suggest');
  eq(got.cmdAsked, [0, true], 'retitle.py --asked sends a request with "asked": true');
  eq(got.cmdBoth, [2, 'Not renamed: --asked and --suggest cannot be used together.'],
    '--asked and --suggest together are refused');
  eq(got.cmdSuggest && got.cmdSuggest[0], 0, 'retitle.py --suggest records a suggestion');
  eq(got.cmdSuggest && got.cmdSuggest[1], 'Not renamed: "Port the parser" is kept as a suggestion. Put it to the user in your reply with the reason. '
    + 'If they agree, run retitle.py --asked with it.', 'and says to suggest it in the reply, and to rename with --asked only if the user agrees');
  const s = (got.titling && got.titling.suggested) || [];
  eq([got.titling && got.titling.format, got.titling && got.titling.last, s.length, s[0] && s[0].key, s[0] && s[0].from, s[0] && s[0].to,
    s[0] && s[0].why, s[0] && typeof s[0].at], [1, null, 1, SID, 'Fix the build', 'Port the parser', 'The work moved from the build to the parser.', 'number'],
  'the suggestion goes into the conversation\'s titling record, keyed by itself, with no "last"');
  eq([got.cmdAgain && got.cmdAgain[0], /^Not noted: "Port the parser" was already suggested at \d{4}-\d\d-\d\d \d\d:\d\d UTC; do not bring it up again\.$/.test(got.cmdAgain && got.cmdAgain[1]),
    got.cmdNoWhy, got.cmdStale && got.cmdStale[0], got.cmdSame, got.titlingAfter],
    [1, true, [1, 'Not noted: give the reason on the lines after the title.'], 1, [1, 'Not noted: "Fix the build" is the title already.'], 1],
    'a title is noted once, and noting it again gives the time of the first; a suggestion needs a reason, passes the word list and differs from the current title');
  eq([got.noteFirst, got.noteSame && got.noteSame.why, got.noteOtherKey, (got.noted && got.noted.suggested || []).length, got.noted && got.noted.last],
    [null, 'why', null, 2, { at: 1764500000003, kind: 'rename', key: 'k3' }],
    'note_suggestion keeps one entry per conversation and title; note_renamed sets "last"');
  eq(got.recent, [12, null], 'recent_titling gives the minutes since the last rename or suggestion within 30 minutes, and nothing after');
  if (got.err) note(got.err);
};
