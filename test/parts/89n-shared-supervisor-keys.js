// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Supervisors of any agent in the shared Python: steward_table.py reads a version 5 table, whose supervisors, leads and
 * tickets may name another agent's conversation, and a version 4 one as before; file_name() and claude_data_dir(); and
 * the supervisor's first line, written and read by the same rules in shared/plugin/hooks/supervisor_line.py and
 * src/supervisor-line.js, for a Claude Code supervisor, a Codex one and an OpenCode one.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const LEAD = S(1), M = S(4), M2 = S(5);
const CX = 'codex:019a-Thread1', OC = 'opencode-plus:ses_SuperVisor01';
const CXM = 'codex:Managed2', OCM = 'opencode-plus:ses_Managed03';

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the supervisor key checks were not run'); return; }
  const line = require(path.join(root, 'src', 'supervisor-line.js'));
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('keys-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(hooks, f));
  /* The same modules in OpenCode's plugin, whose plan_agent.py matches no Claude Code session id. */
  const opencode = path.join(tmp('keys-opencode'), 'hooks');
  fs.mkdirSync(opencode, { recursive: true });
  for (const f of fs.readdirSync(hooks)) fs.copyFileSync(path.join(hooks, f), path.join(opencode, f));
  fs.copyFileSync(path.join(shared, 'opencode', 'plan_agent.py'), path.join(opencode, 'plan_agent.py'));
  const py = (body, args = [], env = {}, dir = hooks) => {
    const r = cp.spawnSync(python, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(dir)})\n${body}`, ...args],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...env } });
    try { return JSON.parse(r.stdout); } catch (_) { return { status: r.status, err: (r.stderr || r.stdout || '').slice(-600) }; }
  };

  /* ── Version 5: supervisors and leads of any agent ── */
  {
    const d = tmp('keys-table');
    fs.writeFileSync(path.join(d, 'stewards.json'), JSON.stringify({ version: 5,
      stewards: {
        [LEAD.toUpperCase()]: { manages: [M], at: 1, title: 'Release supervisor', names: { [M]: 'Fix the build' } },
        [CX]: { manages: [M, M2, OCM], at: 2, title: 'Codex supervisor', names: { [M2]: 'Port the parser' },
          paths: { [OCM]: path.join(d, 'ses_Managed03.json') } },
        [OC]: { manages: [M2, CXM], at: 3, title: 'OpenCode supervisor' },
        'CODEX:Upper': { manages: [M], at: 4 },
        'claude-code:not-a-uuid': { manages: [M], at: 5 },
      },
      leads: {
        [M]: { lead: CX, term: 4, at: 10, why: 'takeover', was: LEAD.toUpperCase(), pending: { to: OC, at: 20, by: 'consent' },
          tell: { kind: 'handover', from: CX, text: 'Keep the tests running.', at: 30 } },
        [M2]: { lead: `claude-code:${S(9).toUpperCase()}`, term: 1, at: 1, why: 'first' },
        [CXM]: { lead: OC, term: 2, at: 1, why: 'first', was: 'CODEX:Upper' },
      },
      tickets: { [`${OC} ${M}`]: { at: 40, term: 4 }, [`${CX} ${CXM}`]: { at: 50, term: 2 }, [`CODEX:Upper ${M}`]: { at: 1, term: 1 } } }));
    const read = (dir) => py(`
import steward_table as t
table = t.read(sys.argv[1])
print(json.dumps([sorted(table), t.lead_entry(table, "${M}"), t.lead_of(table, "${M}"), t.role_of(table, "${CX}", "${M}"),
  t.role_of(table, "${LEAD}", "${M}"), t.lead_entry(table, "${M2}")["lead"], t.lead_of(table, "${CXM}"), t.lead_entry(table, "${CXM}")["was"],
  table.tickets, table.version, t.stewards_of(table, "${CXM}"), t.stewards_of(table, "${OCM}"), t.manages(table, "${CX}", "${OCM}"),
  t.name_of(table, "${CX}"), table["${CX}"]["paths"], t.steward_key("${CX.toUpperCase()}"), t.steward_key("claude-code:${S(9).toUpperCase()}")]))`,
    [d], {}, dir);
    const want = [[LEAD, CX, OC].sort(),
      { lead: CX, term: 4, at: 10, why: 'takeover', was: LEAD, pending: { to: OC, at: 20, by: 'consent' },
        tell: { kind: 'handover', from: CX, text: 'Keep the tests running.', at: 30 } },
      CX, 'lead', 'observer', S(9), OC, '', { [`${OC} ${M}`]: { at: 40, term: 4 }, [`${CX} ${CXM}`]: { at: 50, term: 2 } }, 5,
      [OC], [CX], true, `"Codex supervisor" (${CX})`, { [OCM]: path.join(d, 'ses_Managed03.json') }, '', S(9)];
    eq(read(hooks), want,
      'a version 5 table takes a Codex or OpenCode conversation as a supervisor, a lead, the lead before, the one a hand-over goes to, the one '
        + 'a note is from and the supervisor of a ticket, each with its session id\'s case kept; a Claude Code id reads in lower case, also '
        + 'after "claude-code:"; a source id in upper case or a "claude-code:" key that is no UUID names nobody');
    eq(read(opencode), want, 'and the same table reads the same in OpenCode\'s plugin, whose plan_agent.py does not match a Claude Code session id');
  }
  {
    const d = tmp('keys-table');
    fs.writeFileSync(path.join(d, 'stewards.json'), JSON.stringify({ version: 4,
      stewards: { [LEAD]: { manages: [M, CXM], at: 1, title: 'Release supervisor' } }, leads: { [M]: { lead: LEAD, term: 2, at: 1, why: 'first' } } }));
    eq(py(`
import steward_table as t
table = t.read(sys.argv[1])
print(json.dumps([sorted(table), t.lead_of(table, "${M}"), t.role_of(table, "${LEAD}", "${M}"), t.term_of(table, "${M}"), table.version,
  t.stewards_of(table, "${CXM}"), t.allowed("${CXM}"), t.label_of("${CXM}"), list(t.OTHER_SOURCES)]))`, [d]),
    [[LEAD], LEAD, 'lead', 2, 4, [LEAD], true, 'Codex Plus', ['opencode-plus', 'codex']],
    'a version 4 table reads as before, and a Codex conversation on its list is one a supervisor manages, labelled Codex Plus');
  }

  {
    /* A table older than version 5 was written by a build that knew no Codex conversations: its "all" covers an OpenCode
       conversation as before, but not a Codex one, which counts only when it is on the list. Version 5's "all" covers both. */
    const d4 = tmp('keys-all-4'), d5 = tmp('keys-all-5');
    const CX2 = 'codex:Unlisted9';
    const stewards = { [LEAD]: { manages: [CXM], all: true, at: 1, title: 'Release supervisor' } };
    fs.writeFileSync(path.join(d4, 'stewards.json'), JSON.stringify({ version: 4, stewards }));
    fs.writeFileSync(path.join(d5, 'stewards.json'), JSON.stringify({ version: 5, stewards }));
    const each = (d) => py(`
import steward_table as t
table = t.read(sys.argv[1])
print(json.dumps([t.stewards_of(table, k) for k in ("${CX2}", "${CXM}", "${OCM}", "${M}")]))`, [d]);
    eq([each(d4), each(d5)], [[[], [LEAD], [LEAD], [LEAD]], [[LEAD], [LEAD], [LEAD], [LEAD]]],
      'in a version 4 table "all" leaves out a Codex conversation that is not on the list; in version 5 it covers it');
  }
  {
    const said = (prompt) => py(`
import plan_common as c
print(json.dumps(c.steward_notice(sys.argv[1])))`, [prompt]);
    eq([said('Handoff from "Parser fix" (codex:019a-Thread1): the user asked to rebase.'),
      said('Another Claude session sent a message while you were working:\n<cross-session-message from="x">Handoff from "Parser fix": rebase'),
      said('Please hand this off: Handoff from a friend')],
    [true, true, false], 'a turn a hand-off begins counts as a notice\'s turn, wrapped or not; quoting one does not');
  }

  /* ── File names and the data directory ── */
  {
    const got = py(`
import os, steward_table as t
names = [t.file_name(k) for k in json.loads(sys.argv[1])]
os.environ["CLAUDE_CONFIG_DIR"] = sys.argv[2]
mine = t.claude_data_dir()
del os.environ["CLAUDE_CONFIG_DIR"]
os.environ["HOME"] = sys.argv[3]
print(json.dumps([names, mine, t.claude_data_dir()]))`,
    [JSON.stringify(['codex:abc', OC, LEAD.toUpperCase(), `claude-code:${LEAD}`, 'CODEX:abc', 'no key', '', 'codex:a:b']), '/config/here', '/home/someone']);
    eq(got, [['codex__abc', 'opencode-plus__ses_SuperVisor01', LEAD, LEAD, '', '', '', ''],
      path.join('/config/here', 'plugins', 'data', 'agent-work-plan-claude-code-extras'),
      path.join('/home/someone', '.claude', 'plugins', 'data', 'agent-work-plan-claude-code-extras')],
    'file_name() leaves a bare id as it is, in lower case, makes the colon of any other key "__", and gives nothing for what is not a key; '
      + 'claude_data_dir() is Claude Code Plus\'s plugin data under CLAUDE_CONFIG_DIR, or ~/.claude without it');
  }

  /* ── The supervisor's first line: one set of examples for both readings ── */
  {
    const keys = [LEAD, LEAD.toUpperCase(), CX, OC, `claude-code:${LEAD.toUpperCase()}`, 'CODEX:x', 'codex:', 'codex:a b', 'claude-code:abc', '', 'x'.repeat(10),
      `codex:${'y'.repeat(200)}`, `codex:${'y'.repeat(201)}`];
    const titles = ['Release notes', 'Fix "the" parser\nnow\u{1F451} \u{1F4E9}️', ' ⏳ Temp\ttitle  ', '', '\u{1F451}', '中'.repeat(250), LEAD, CX,
      'a\u0000b\u007Fc', 'Unread ✉︎'];
    const lines = [
      `Sent by the supervisor "Release" (${LEAD}) for the user:`, `Sent by the supervisor (${LEAD}) for the user:`,
      `sent BY THE Supervisor "Release" (${LEAD.toUpperCase()}) FOR the USER:`, `Sent by the steward "Old" (${LEAD}) for the user:`,
      `Sent by the supervisor "Codex one" (${CX}) for the user:`, `Sent by the supervisor (${OC}) for the user:  \t`,
      `Sent by the supervisor "A" (${CX}) for the user:\r`, `Sent by the supervisor "A" (${CX}) for the user:\r\r`,
      `Sent by the supervisor "A" (CODEX:Th) for the user:`, `Sent by the supervisor "A" (codex:Th) for the user: more`,
      ` Sent by the supervisor "A" (${CX}) for the user:`, `Sent by the supervisor "A (x)" (${CX}) for the user:`,
      `Sent by the supervisor "A" (B" (${CX}) for the user:`, `Sent by the supervisor "" (${CX}) for the user:`,
      `Sent by the supervisor " (${CX}) for the user:`, `Sent by the supervisor A (${CX}) for the user:`,
      `Sent by the supervisor "A"(${CX}) for the user:`, `Sent by the supervisor "A" (${CX} ) for the user:`,
      `Sent by the supervisor "A" (claude-code:${LEAD.toUpperCase()}) for the user:`, `Sent by the supervisor "A" (claude-code:x) for the user:`,
      `Sent by the boss "A" (${CX}) for the user:`, 'Sent by the supervisor "A" () for the user:', '', `Sent by the supervisor "A\tB" (${CX}) for the user:`,
      `Sent by the supervisor "A" (${CX}) for the user:\r `];
    const texts = [`Sent by the supervisor "A" (${CX}) for the user:\nRun the tests.\nThen push.`, `\n \t Sent by the supervisor (${LEAD}) for the user:\r\nGo on.`,
      `Sent by the supervisor "A" (${CX}) for the user:`, `Please read:\nSent by the supervisor "A" (${CX}) for the user:\nNot this.`,
      `Sent by the supervisor "A" (${OC}) for the user: and more\nbody`, '', `　Sent by the supervisor "A" (${CX}) for the user:\nx`];
    const js = {
      clean: titles.map((t) => line.cleanTitle(t)),
      key: keys.map((k) => line.keyOf(k)),
      first: titles.flatMap((t) => [LEAD, CX, OC].map((k) => line.firstLine({ title: t, key: k }))).concat(keys.map((k) => line.firstLine({ title: 'T', key: k }))),
      parse: lines.map((l) => line.parse(l)),
      sender: texts.map((t) => line.senderOf(t)),
      body: texts.map((t) => line.bodyOf(t)),
    };
    const got = py(`
import supervisor_line as L, messaging as M
d = json.loads(sys.argv[1])
print(json.dumps({
  "clean": [L.clean_title(t) for t in d["titles"]],
  "key": [L.key_of(k) for k in d["keys"]],
  "first": [L.first_line(t, k) for t in d["titles"] for k in d["three"]] + [L.first_line("T", k) for k in d["keys"]],
  "parse": [L.parse_line(l) for l in d["lines"]],
  "sender": [L.sender_of(t) for t in d["texts"]],
  "body": [L.body_of(t) for t in d["texts"]],
  "messaging": [M.clean_title(t) for t in d["titles"]],
}))`, [JSON.stringify({ titles, keys, lines, texts, three: [LEAD, CX, OC] })]);
    for (const k of Object.keys(js)) eq(got[k], js[k], `supervisor_line.py and src/supervisor-line.js agree on every example of ${k}`);
    eq(got.messaging, js.clean, 'and a title is cleaned as messaging.py cleans the title of a message between conversations');
    eq([js.parse.filter(Boolean).length, js.parse.length - js.parse.filter(Boolean).length], [12, 13], 'and the lines hold both kinds: first lines and lines that are not');
    eq([line.firstLine({ title: 'Release supervisor', key: LEAD }), line.firstLine({ title: 'Codex "one"', key: CX }), line.firstLine({ title: OC, key: OC }),
      line.firstLine({ title: '', key: LEAD.toUpperCase() }), line.firstLine({ title: 'X', key: 'CODEX:x' })],
    [`Sent by the supervisor "Release supervisor" (${LEAD}) for the user:`, `Sent by the supervisor "Codex 'one'" (${CX}) for the user:`,
      `Sent by the supervisor (${OC}) for the user:`, `Sent by the supervisor (${LEAD}) for the user:`, ''],
    'the line names a Claude Code supervisor by its session id in lower case and another agent\'s by its key, leaves out a title that is empty or the key, '
      + 'and is not written for a key whose source id is not in lower case');
    eq([js.parse[2], js.parse[4], js.parse[5], js.parse[8], js.parse[18]],
      [{ key: LEAD, title: 'Release', sourceId: 'claude-code', sessionId: LEAD }, { key: CX, title: 'Codex one', sourceId: 'codex', sessionId: '019a-Thread1' },
        { key: OC, title: '', sourceId: 'opencode-plus', sessionId: 'ses_SuperVisor01' }, null, { key: LEAD, title: 'A', sourceId: 'claude-code', sessionId: LEAD }],
      'reading the line: letters outside the title and the key in any case, a UUID in lower case, a session id with its case, a source id only in lower case, '
        + 'and "claude-code:" before a UUID as the bare id');
    eq(py(`
import steward_table as t
print(json.dumps([t.sender_of(x) for x in json.loads(sys.argv[1])]))`, [JSON.stringify(texts.slice(0, 3))]),
    [[CX, 'A'], [LEAD, ''], [CX, 'A']], 'steward_table.sender_of() gives the supervisor\'s key and title by the same reading');
  }

  /* ── A title record naming another agent's supervisor ── */
  {
    const d = tmp('keys-title');
    const plan = path.join(d, `${M}.json`);
    const rec = (steward) => { fs.writeFileSync(path.join(d, `${M}.title.json`), JSON.stringify({ format: 1, title: 'T', by: 'supervisor', at: 5, steward })); };
    const steward = (s) => { rec(s); return py('import plan_common as C\nprint(json.dumps(C.read_title(sys.argv[1])["steward"]))', [plan]); };
    eq([steward(LEAD.toUpperCase()), steward(OC), steward(CX), steward('')], [LEAD, OC, CX, ''],
      'read_title() takes a Claude Code supervisor\'s id in lower case and another agent\'s supervisor key with its case kept');
  }
};
