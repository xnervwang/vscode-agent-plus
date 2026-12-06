// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor's requests in the shared Python (shared/plugin/hooks/supervising.py): request_relay, request_manage,
 * request_take_lead and request_hand_over against a stand-in window: answered, never taken, taken and left unanswered,
 * refused before a request is written, and not written at all; the request's caller, via and call; describe() for a
 * tool; steward-relay.py writing through them the request it always wrote, plus those three fields; and the injection's
 * check for a supervisor in another agent's plugin.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const S = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
const LEAD = S(1), OBS = S(2), M = S(4);
const CX = 'codex:019a-Thread1', OC = 'opencode-plus:ses_SuperVisor01';
const CXM = 'codex:Managed2', OCM = 'opencode-plus:ses_Managed03';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/* `o` with its keys in order, for comparing requests whatever order their fields were written in. */
const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: the supervisor request checks were not run'); return; }
  const shared = path.join(root, 'shared', 'plugin');
  const hooksOf = {};
  for (const agent of ['claude', 'codex', 'opencode']) {
    const dir = path.join(tmp(`requests-${agent}`), 'hooks');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(path.join(shared, 'hooks'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(dir, f));
    /* Every agent's plugin has the table reader its supervisor tools need; only Claude Code's has its own plan_agent.py among them. */
    for (const f of fs.readdirSync(path.join(shared, 'claude')).filter((x) => x.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'claude', f), path.join(dir, f));
    fs.copyFileSync(path.join(shared, agent, 'plan_agent.py'), path.join(dir, 'plan_agent.py'));
    hooksOf[agent] = dir;
  }
  const config = tmp('requests-config');
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: config };
  const py = (agent, body, args = []) => {
    const r = cp.spawnSync(python, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(hooksOf[agent])})\n${body}`, ...args],
      { encoding: 'utf8', env, timeout: 120000 });
    try { return JSON.parse(r.stdout); } catch (_) { return { status: r.status, err: (r.stderr || r.stdout || '').slice(-900) }; }
  };
  const plans = tmp('requests-plans');
  const cxPlan = path.join(plans, 'Managed2.json'), ocPlan = path.join(plans, 'ses_Managed03.json');
  /* The table every case starts from: a Codex supervisor that leads a Codex and an OpenCode conversation and observes a
     Claude Code one, which a Claude Code supervisor leads. */
  const table = (over = {}) => ({ version: 5,
    stewards: Object.assign({
      [LEAD]: { manages: [M], at: 1, title: 'Release supervisor', names: { [M]: 'Fix the build' } },
      [OBS]: { manages: [M], at: 2, title: 'Night supervisor', names: { [M]: 'Fix the build' } },
      [CX]: { manages: [M, CXM, OCM], at: 3, title: 'Codex supervisor', names: { [M]: 'Fix the build', [CXM]: 'Port the parser', [OCM]: 'Docs pass' },
        paths: { [CXM]: cxPlan, [OCM]: ocPlan } },
      [OC]: { manages: [CXM], at: 4, title: 'OpenCode supervisor', names: { [CXM]: 'Port the parser' } },
    }, over.stewards || {}),
    leads: Object.assign({ [M]: { lead: LEAD, term: 3, at: 1, why: 'first' }, [CXM]: { lead: CX, term: 2, at: 1, why: 'first' },
      [OCM]: { lead: CX, term: 1, at: 1, why: 'first' } }, over.leads || {}),
    tickets: over.tickets || {} });

  /* ── The four functions against a stand-in window ── */
  {
    const data = tmp('requests-data');
    fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table()));
    const got = py('codex', `
import os, re, threading, time
import supervising as S, plan_common as C
data, plan, tables = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
relay = os.path.join(data, "relay")
REQ = re.compile(r"^([0-9a-f-]{36})\\.v4\\.json$")

def use(name):
    with open(os.path.join(data, "stewards.json"), "w") as fh:
        json.dump(tables[name], fh)

def window(answer, seen, hand_back):
    end = time.time() + 20
    while time.time() < end:
        for n in (os.listdir(relay) if os.path.isdir(relay) else []):
            m = REQ.match(n)
            if not m:
                continue
            taken = os.path.join(relay, m.group(1) + ".taken-123")
            os.rename(os.path.join(relay, n), taken)
            with open(taken, encoding="utf-8") as fh:
                seen.append(json.load(fh))
            if hand_back:
                time.sleep(0.3)
                os.rename(taken, os.path.join(relay, n))
            elif answer is not None:
                C.write_atomic(os.path.join(relay, m.group(1) + ".result.json"), json.dumps(answer))
                os.remove(taken)
            return
        time.sleep(0.02)

def ask(answer, fn, *args, **kw):
    """The result, the requests the window saw, the files left, the time it took and describe()'s words."""
    seen, hand_back = [], kw.pop("hand_back", False)
    t = threading.Thread(target=window, args=(answer, seen, hand_back))
    if answer is not False:
        t.start()
    started = time.time()
    got = fn(*args, data=kw.pop("data", data), **kw)
    took = time.time() - started
    if answer is not False:
        t.join()
    left = sorted(os.listdir(relay)) if os.path.isdir(relay) else []
    for n in left:
        os.remove(os.path.join(relay, n))
    return got, seen, left, took

def kind_of(fn):
    return {S.request_relay: "relay", S.request_manage: "manage", S.request_take_lead: "take-lead", S.request_hand_over: "hand-over"}[fn]

out = {}
def case(name, answer, fn, *args, **kw):
    got, seen, left, took = ask(answer, fn, *args, **kw)
    out[name] = {"outcome": got.get("outcome"), "reason": got.get("reason"), "extra": got.get("extra"), "check": got["local"].get("check"),
                 "request": seen[0] if seen else None, "left": left, "said": S.describe(got, kind_of(fn)), "ok": S.succeeded(got, kind_of(fn)),
                 "quick": took < 3}

use("base")
case("send", {"outcome": "submitted", "reason": "", "extra": 1}, S.request_relay, "${CX}", " ${CXM}", "  Run the tests.\\n")
case("untaken", False, S.request_relay, "${CX}", "${CXM}", "Run the tests.", wait=1)
case("unclear", None, S.request_relay, "${CX}", "${CXM}", "Run the tests.", wait=5, claimed_wait=1)
case("handedBack", True, S.request_relay, "${CX}", "${CXM}", "Run the tests.", wait=5, claimed_wait=1, hand_back=True)
case("claudeUntaken", False, S.request_relay, "${LEAD}", "${M}", "Go on.", via="command", wait=0.5)
case("claudeUntakenTool", False, S.request_relay, "${LEAD}", "${M}", "Go on.", wait=0.5)
case("observer", False, S.request_relay, "${CX}", "${M}", "Go on.")
case("noCaller", False, S.request_relay, "not a key", "${CXM}", "Go on.")
case("noAction", False, S.request_relay, "${CX}", "${CXM}", "Go on.", action="close")
case("noKey", False, S.request_relay, "${CX}", "Port the parser", "Go on.")
case("source", False, S.request_relay, "${CX}", "gemini:abc", "Go on.")
case("empty", False, S.request_relay, "${CX}", "${CXM}", "  \\n")
case("dated", False, S.request_relay, "${CX}", "${CXM}", "Release 2026-11-30", action="rename")
with open(plan[:-5] + ".title.json", "w") as fh:
    json.dump({"format": 1, "title": "Port the parser", "by": "user", "at": int(time.time() * 1000) - 3600000, "steward": ""}, fh)
case("usersTitle", False, S.request_relay, "${CX}", "${CXM}", "Parser port", action="rename")
case("asked", {"outcome": "submitted", "reason": ""}, S.request_relay, "${CX}", "${CXM}", "Parser port", action="rename", asked=True)
os.remove(plan[:-5] + ".title.json")
titling = os.path.join(data, "codex__019a-Thread1.titling.json")
out["askedNotRecorded"] = os.path.exists(titling)
case("renamed", {"outcome": "submitted", "reason": "", "ticked": True}, S.request_relay, "${CX}", "${CXM}", "Parser work", action="rename")
with open(titling) as fh:
    out["recorded"] = json.load(fh)["last"]["key"]
case("renamedAgain", {"outcome": "submitted", "reason": ""}, S.request_relay, "${CX}", "${CXM}", "Parser port", action="rename")
case("failed", False, S.request_relay, "${CX}", "${CXM}", "Go on.", data=os.path.join(data, "stewards.json"))

case("take", {"outcome": "submitted", "reason": "Ticked."}, S.request_manage, "${CX}", "take", key=" Docs pass ")
case("all", {"outcome": "submitted", "reason": "Turned on"}, S.request_manage, "${CX}", "all", value="on")
case("manageUntaken", False, S.request_manage, "${OC}", "new", value="off", wait=1)
case("noOp", False, S.request_manage, "${CX}", "close", key="x")
case("noName", False, S.request_manage, "${CX}", "drop", key="  ")
case("noValue", False, S.request_manage, "${CX}", "all", value="maybe")

case("ask", {"outcome": "ask", "question": "Should I take over?"}, S.request_take_lead, "${CX}", "${M}", ask=True)
case("noTicket", False, S.request_take_lead, "${CX}", "${M}")
case("already", False, S.request_take_lead, "${CX}", "${CXM}")
use("ticket")
case("pending", {"outcome": "pending", "lead": "${LEAD}"}, S.request_take_lead, "${CX}", "${M}")
case("leadNow", {"outcome": "lead"}, S.request_take_lead, "${CX}", "${M}")
use("handing")
case("handedOver", {"outcome": "submitted", "lead": "${OC}"}, S.request_hand_over, "${CX}", "${CXM}", " Over to OpenCode.\\n")
case("kept", {"outcome": "kept"}, S.request_hand_over, "${CX}", "${CXM}", "Over to OpenCode.")
case("notTheLead", False, S.request_hand_over, "${OC}", "${CXM}", "I take it.")
case("noNote", False, S.request_hand_over, "${CX}", "${CXM}", "")
case("handUnclear", None, S.request_hand_over, "${CX}", "${CXM}", "Over to OpenCode.", claimed_wait=1)
print(json.dumps(out))`, [data, cxPlan, JSON.stringify({
      base: table(),
      ticket: table({ tickets: { [`${CX} ${M}`]: { at: Date.now() - 60000, term: 3 } } }),
      handing: table({ leads: { [CXM]: { lead: CX, term: 2, at: 1, why: 'first', pending: { to: OC, at: Date.now(), by: 'consent' } } } }),
    })]);
    if (got.err) { eq(got.err, '', 'the request cases ran'); return; }
    const req = (r) => r && Object.assign({}, r, { id: UUID.test(r.id), at: typeof r.at === 'number' });
    const g = got;
    eq([g.send.outcome, g.send.extra, req(g.send.request), g.send.left, g.send.said, g.send.ok],
      ['submitted', 1, { id: true, action: 'send', to: CXM, text: 'Run the tests.', at: true, steward: CX, term: 2, caller: CX, via: 'tool',
        call: { tool: 'supervise_relay', text: '  Run the tests.\n', to: ` ${CXM}`, action: 'send', asked: false }, seq: 1 }, [],
      'Sent: it reached the conversation as the user\'s message.', true],
    'request_relay writes the request with the caller\'s key as steward and caller, "tool" as via and the call as given, '
      + 'and passes the window\'s answer back unchanged, leaving no file');
    const elsewhere = 'no VS Code window took the request within 1 second. A supervisor outside Claude Code acts through Claude Code Plus, '
      + 'so it needs that extension installed on this machine and open in a VS Code window.';
    eq([g.untaken.outcome, g.untaken.reason, g.untaken.left, g.untaken.quick, g.untaken.said, g.untaken.ok],
      ['untaken', elsewhere, [], true, `Not done: ${elsewhere}`, false],
      'a request of another agent\'s supervisor that no window takes is withdrawn and comes back untaken, saying it needs a VS Code window with Claude Code Plus');
    eq([g.unclear.outcome, g.unclear.reason, g.unclear.left.map((n) => /\.taken-123$/.test(n)), g.unclear.quick, g.unclear.said],
      ['unclear', 'a VS Code window took the request but gave no answer within 1 second.', [true], true,
        'Unclear whether it was done: a VS Code window took the request but gave no answer within 1 second.'],
      'a request a window took and did not answer comes back unclear once the wait for its answer runs out');
    eq([g.handedBack.outcome, g.handedBack.left], ['untaken', []],
      'a request a window put back without carrying it out is withdrawn at the end of the wait, and comes back untaken');
    eq([g.claudeUntaken.reason, g.claudeUntakenTool.reason],
      ['no VS Code window that shows that conversation took the request. If no window has it open, --resume opens it.',
        'no VS Code window that shows that conversation took the request.'],
      'a Claude Code supervisor\'s message no window took says as steward-relay.py does that none shows the conversation, and names --resume only for the command');
    const observed = `"Fix the build" is led by "Release supervisor" (${LEAD}); you observe it. To act on it, call supervise_take_lead with key ${M} and ask true.`;
    eq(['observer', 'noCaller', 'noAction', 'noKey', 'source', 'empty', 'dated'].map((k) => [g[k].outcome, g[k].check, g[k].request, g[k].ok]),
      ['lead', 'caller', 'action', 'key', 'source', 'text', 'title'].map((c) => ['refused', c, null, false]),
      'request_relay refuses before it writes a request: a conversation the caller observes, a caller or a conversation that is not a key, an action '
        + 'other than send and rename, a source no supervisor reaches, an empty text and a title the rules refuse');
    eq([g.observer.reason, g.observer.said, g.source.said, g.empty.said, /^Not done: the title has "2026-11-30", a date, which goes stale/.test(g.dated.said)],
      [observed, `Not sent: ${observed}`, 'Not done: a supervisor cannot send to conversations of gemini.', 'Not done: the message is empty.', true],
      'the reasons are steward-relay.py\'s, with the supervise tool named where the script names a command');
    eq([g.usersTitle.check, g.usersTitle.said.endsWith('; suggest the new title in your reply instead. Once the user agrees, rename it with supervise_relay, action rename and asked true.'),
      /the user named this conversation/.test(g.usersTitle.said)], ['title', true, true],
    'a rename of a conversation whose title the user set says to suggest it first and how to rename once the user agrees, with the tool');
    eq([req(g.asked.request), g.askedNotRecorded], [{ id: true, action: 'rename', to: CXM, text: 'Parser port', at: true, steward: CX, term: 2, asked: true, source: 'codex',
      caller: CX, via: 'tool', call: { tool: 'supervise_relay', text: 'Parser port', to: CXM, action: 'rename', asked: true }, seq: 1 }, false],
    'a rename the user asked for is not stopped by the user\'s title, has asked and no saidAt, carries the source of another agent\'s conversation, and is not recorded as the supervisor\'s');
    eq([g.renamed.said, g.recorded, /^Your last rename or title suggestion was under a minute ago\..*\nRenamed\.$/s.test(g.renamedAgain.said)],
      ['Renamed. It is now ticked for you in the Supervisor panel.', CXM, true],
      'a supervisor\'s own rename is recorded in its titling record, named after its key, and the next one within 30 minutes says to ask the user first');
    eq([g.failed.outcome, /^the request could not be written \(/.test(g.failed.reason), g.failed.ok], ['failed', true, false],
      'a request that cannot be written comes back failed');

    eq([req(g.take.request), g.take.said, req(g.all.request), g.all.said],
      [{ id: true, action: 'take', to: 'Docs pass', text: '', at: true, steward: CX, caller: CX, via: 'tool',
        call: { tool: 'supervise_manage', text: '', op: 'take', key: ' Docs pass ', value: '' }, seq: 1 }, 'Done: Ticked.',
      { id: true, action: 'all', to: 'on', text: '', at: true, steward: CX, caller: CX, via: 'tool',
        call: { tool: 'supervise_manage', text: '', op: 'all', key: '', value: 'on' }, seq: 1 }, 'Done: Turned on.'],
    'request_manage writes the change of list with no lead term, the conversation as named or on or off in `to`, and the call with op, key and value');
    eq([g.manageUntaken.outcome, ['noOp', 'noName', 'noValue'].map((k) => [g[k].check, g[k].said])],
      ['untaken', [['op', "Not done: there is no op 'close'; use take, drop, all or new."], ['key', 'Not done: no conversation was named.'],
        ['value', 'Not done: op all takes on or off.']]],
      'request_manage comes back untaken when no window takes it, and refuses an op it does not know, no conversation, and a switch that is neither on nor off');

    eq([req(g.ask.request), g.ask.ok, g.ask.said],
      [{ id: true, action: 'take-lead', to: M, text: '', at: true, steward: CX, term: 3, ask: true, caller: CX, via: 'tool',
        call: { tool: 'supervise_take_lead', text: '', key: M, ask: true }, seq: 1 }, true,
      'Ask the user this, word for word, and end your turn without acting on the conversation:\n\nShould I take over?\n\nOnly a clear yes in the user\'s next '
        + `message counts. Then call supervise_take_lead with key ${M} and ask false. Otherwise take nothing over, and say so in one line.`],
    'request_take_lead with ask writes the take-over request with the lead term and gives the window\'s question with how to go on, naming the tool');
    eq([g.noTicket.said, g.already.outcome, g.already.said, g.already.ok, g.already.request],
      [`Not done: you have not asked the user whether to take over "Fix the build". Ask the user again with supervise_take_lead, key ${M} and ask true.`,
        'already', 'You already lead "Port the parser"; act on it as the user asked.', true, null],
      'a take-over the user was not asked about is refused before a request is written, and one of a conversation the caller already leads writes no request');
    eq([g.pending.said, g.leadNow.said],
      [`Agreed: "Release supervisor" (${LEAD}) is asked to hand "Fix the build" over to you, and leads it until then, at most 10 minutes. A notice tells you when you lead it; send it nothing before that.`,
        'You lead "Fix the build" now. A notice asks you to tell the conversation so; do that before you go on with what the user asked.'],
      'after the user agreed, the window\'s answer says who is asked to hand the conversation over, or that the caller leads it now');

    eq([req(g.handedOver.request), g.handedOver.said, g.kept.said, g.kept.ok],
      [{ id: true, action: 'hand-over', to: CXM, text: 'Over to OpenCode.', at: true, steward: CX, term: 2, caller: CX, via: 'tool',
        call: { tool: 'supervise_hand_over', text: ' Over to OpenCode.\n', key: CXM }, seq: 1 },
      `Handed over: the note was sent to "Port the parser", and "OpenCode supervisor" (${OC}) leads it now; you observe it.`,
      `Handed over: "Port the parser" is not open in a VS Code window, so it is shown the note at its next turn; "OpenCode supervisor" (${OC}) leads it now and you observe it.`, true],
    'request_hand_over writes the note with the lead term and says who leads the conversation now, also when the note waits for its next turn');
    eq([g.notTheLead.said, g.noNote.said, g.handUnclear.outcome],
      [`Not done: Only "Codex supervisor" (${CX}), the lead handing "Port the parser" over, can call supervise_hand_over for it.`, 'Not done: the note is empty.', 'unclear'],
      'a hand-over by anyone but the outgoing lead, or with no note, is refused; one taken without an answer is unclear');
  }

  /* ── steward-relay.py through the functions ── */
  {
    const data = tmp('requests-relay');
    fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table({ leads: { [M]: { lead: LEAD, term: 3, at: 1, why: 'first',
      pending: { to: OBS, at: Date.now(), by: 'consent' } } }, tickets: {} })));
    fs.mkdirSync(path.join(data, 'windows'), { recursive: true });
    fs.writeFileSync(path.join(data, 'windows', `${process.pid}.json`), JSON.stringify({ pid: process.pid, at: Date.now(), name: 'Main', folders: [], sessions: [LEAD, OBS, M] }));
    const relay = async (as, args, input = '') => {
      const dir = path.join(data, 'relay');
      // A file, as a shell gives a here-document: the script takes no message from a socket.
      const f = path.join(tmp('requests-input'), 'input.txt');
      fs.writeFileSync(f, input);
      const fd = fs.openSync(f, 'r');
      const kid = cp.spawn(python, ['-B', path.join(hooksOf.claude, 'steward-relay.py'), ...args, data],
        { env: { ...env, CLAUDE_CODE_SESSION_ID: as }, stdio: [fd, 'pipe', 'pipe'] });
      fs.closeSync(fd);
      let out = '';
      kid.stdout.on('data', (d) => { out += d; });
      const asked = [];
      const timer = setInterval(() => {
        let names = [];
        try { names = fs.readdirSync(dir); } catch (_) { return; }
        for (const n of names) {
          const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
          if (!m) continue;
          let r;
          try { r = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (_) { continue; }
          fs.unlinkSync(path.join(dir, n));
          asked.push(r);
          fs.writeFileSync(path.join(dir, m[1] + '.result.json'), JSON.stringify({ outcome: 'submitted' }));
        }
      }, 40);
      const code = await new Promise((r) => kid.on('close', r));
      clearInterval(timer);
      return { code, out: out.trim(), request: asked[0] ? sorted(Object.assign({}, asked[0], { id: UUID.test(asked[0].id), at: typeof asked[0].at === 'number' })) : null };
    };
    const said = Date.UTC(2026, 10, 30, 8, 0, 0);
    const runs = [
      await relay(LEAD, [M], 'Run the tests again.\n'),
      await relay(LEAD, ['--rename', M, '--said-at', '2026-11-30 08:00:00 UTC'], 'Port the parser\n'),
      await relay(LEAD, ['--take'], 'Fix  the build\n'),
      await relay(LEAD, ['--all', 'on']),
      await relay(OBS, ['--take-lead', M, '--ask']),
      await relay(LEAD, ['--hand-over', M], 'Over to the night supervisor.\n'),
    ];
    const base = { id: true, at: true, steward: LEAD, caller: LEAD, via: 'command', seq: 1 };
    eq(runs.map((r) => [r.code, r.request]), [
      [0, sorted(Object.assign({}, base, { action: 'send', to: M, text: 'Run the tests again.', term: 3,
        call: { tool: 'supervise_relay', text: 'Run the tests again.', to: M, action: 'send', asked: false } }))],
      [0, sorted(Object.assign({}, base, { action: 'rename', to: M, text: 'Port the parser', term: 3, asked: true, saidAt: said,
        call: { tool: 'supervise_relay', text: 'Port the parser', to: M, action: 'rename', asked: true } }))],
      [0, sorted(Object.assign({}, base, { action: 'take', to: 'Fix the build', text: '',
        call: { tool: 'supervise_manage', text: '', op: 'take', key: 'Fix the build', value: '' } }))],
      [0, sorted(Object.assign({}, base, { action: 'all', to: 'on', text: '', call: { tool: 'supervise_manage', text: '', op: 'all', key: '', value: 'on' } }))],
      [1, sorted(Object.assign({}, base, { steward: OBS, caller: OBS, action: 'take-lead', to: M, text: '', term: 3, ask: true,
        call: { tool: 'supervise_take_lead', text: '', key: M, ask: true } }))],
      [0, sorted(Object.assign({}, base, { action: 'hand-over', to: M, text: 'Over to the night supervisor.', term: 3,
        call: { tool: 'supervise_hand_over', text: 'Over to the night supervisor.', key: M } }))]],
    'steward-relay.py writes each of its plain message, rename, --take, --all, --take-lead and --hand-over requests with the fields it always had, '
      + 'and caller, "command" as via and the call as given');
    eq(runs.map((r) => r.out), ['Sent: it was typed into the conversation\'s message input and sent as the user\'s message.', 'Renamed.', 'Done: submitted.',
      'Done: submitted.', 'Not done: submitted.', `Handed over: the note was sent to "Fix the build", and "Night supervisor" (${OBS}) leads it now; you observe it.`],
    'and prints what it always printed for the window\'s answer');
  }

  /* ── The injection's check, in an agent whose plugin has the table reader for its supervisor tools ── */
  {
    const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table()));
    const managed = (agent, session, steward) => {
      const d = tmp(`requests-inject-${agent}`);
      const plan = path.join(d, `${session}.json`);
      if (steward) fs.writeFileSync(path.join(d, `${session}.steward.json`), JSON.stringify({ format: 1, lead: steward, stewards: [] }));
      return py(agent, `
import importlib.util
spec = importlib.util.spec_from_file_location("inject", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(json.dumps(m.managed(sys.argv[2], {"session_id": sys.argv[3]})))`, [path.join(hooksOf[agent], 'inject-work-plan.py'), plan, session]);
    };
    eq([managed('codex', 'Managed2'), managed('codex', 'Other7'), managed('opencode', 'ses_Managed03'), managed('opencode', 'ses_Alone0001'),
      managed('opencode', 'ses_Alone0002', { sourceId: 'codex', sessionId: 'x' })],
    [true, false, true, false, true],
    'with the table reader in its plugin, Codex\'s and OpenCode\'s injection finds their conversations in Claude Code Plus\'s table under their own keys, '
      + 'and OpenCode\'s still reads the lead its extension wrote beside the plan');
  }
};
