#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/hook_runner.py; sync-shared.js copies it, so edit it there.

"""Runs several hook scripts on one event in one Python process, and prints one answer for them all.

An extension registers its own entry script as the command for each event. The entry script calls main() with a table
from event name to the scripts to run, in order, each with the seconds it may take:

    hook_runner.main({"Stop": [("nudge-work-plan.py", 30), ...], ...}, "claude")

Each script runs as if it had been started on its own, as `<script> <data directory>` with the event on standard input:
it is loaded as a new module object, its main() is called, and the one JSON object it prints is its answer. The modules it
imports, such as plan_common, are loaded once and kept for the scripts after it. Afterwards sys.argv, sys.path,
os.environ, the current directory and the standard streams are put back as they were. A script that is missing, fails
to load, raises or calls sys.exit() is reported in one line on standard error and counts as silent, and the scripts
after it still run.

The budget is the time the host allows the command, by default the sum of the scripts' seconds. Before a script starts,
if what is left of the budget falls short of the seconds it may take by more than GRACE, it and the scripts after it
are skipped and named on standard error: the host would kill the process part way, and every answer would be lost
with it.

The answers are merged by the rules of the host the entry names (HOSTS):
  - each additionalContext, joined by a blank line in the scripts' order, under one hookSpecificOutput named for the
    event;
  - any decision "block" makes the answer a block, its reasons joined by a blank line. Where the host reads no
    additionalContext beside a block (Codex's Stop), the contexts are added to the reason after them;
  - each systemMessage, joined by a line break.
Anything else in an answer, such as a permissionDecision or a decision other than "block", is left out and named on
standard error: a hook that decides whether a call may run stays a command of its own.

On Python 3.8 and later, with an absolute data directory, bytecode goes to <data directory>/pycache rather than beside
the scripts in the installed plugin (use_bytecode_cache); the scripts allow writing it when sys.pycache_prefix is set.
"""
import importlib.util
import io
import json
import os
import re
import sys
import time

# Per host, the events where a block carries no additionalContext beside it, so the contexts go into the reason.
# Claude Code reads both on every event; Codex reads only decision and reason on Stop.
HOSTS = {"claude": {"context_in_reason": ()}, "codex": {"context_in_reason": ("Stop",)}}
HOOKS = os.path.dirname(os.path.abspath(__file__))
KNOWN = ("hookSpecificOutput", "decision", "reason", "systemMessage")
# A script's seconds are only an allowance. With the budget at their sum, an event that runs one script would otherwise
# always start it with a little less than that. Running short by less than this does not skip a script.
GRACE = 0.5
CACHE_DIR = "pycache"


def say(line):
    try:
        sys.stderr.write("hook_runner: %s\n" % line)
    except Exception:
        pass


def use_bytecode_cache(data_dir):
    """From now on, writes bytecode under <data_dir>/pycache, if Python is 3.8 or later and data_dir is absolute.
    Returns whether it does."""
    if sys.version_info < (3, 8) or not isinstance(data_dir, str) or not data_dir or "$" in data_dir \
            or not os.path.isabs(data_dir):
        return False
    sys.pycache_prefix = os.path.join(data_dir, CACHE_DIR)
    sys.dont_write_bytecode = False
    return True


def run_script(path, payload, args):
    """Runs the script at `path` as `<path> <args>`, with `payload` (bytes) on standard input. Its standard output, or
    None when it failed."""
    saved = (sys.argv, list(sys.path), dict(os.environ), sys.stdin, sys.stdout, sys.stderr, sys.dont_write_bytecode)
    try:
        cwd = os.getcwd()
    except OSError:
        cwd = None
    out = io.StringIO()
    name = os.path.basename(path)
    try:
        sys.argv = [path] + list(args)
        sys.stdin = io.TextIOWrapper(io.BytesIO(payload), encoding="utf-8")
        sys.stdout = out
        spec = importlib.util.spec_from_file_location("hook_" + re.sub(r"\W", "_", os.path.splitext(name)[0]), path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.main()
        return out.getvalue()
    except SystemExit as e:
        say("%s exited (%s); its answer is left out" % (name, e.code))
    except Exception as e:
        say("%s failed: %s: %s" % (name, type(e).__name__, e))
    finally:
        sys.argv, sys.stdin, sys.stdout, sys.stderr, sys.dont_write_bytecode = saved[0], saved[3], saved[4], saved[5], saved[6]
        sys.path[:] = saved[1]
        if os.environ != saved[2]:
            os.environ.clear()
            os.environ.update(saved[2])
        if cwd is not None:
            try:
                os.chdir(cwd)
            except OSError:
                pass
    return None


def answer_of(text):
    """The JSON object a script printed, or None when it printed no object."""
    text = (text or "").strip()
    if not text:
        return None
    try:
        value = json.loads(text)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


def merge(answers, event, host):
    """Merges `answers`, [(script name, answer)], into one by the rules of `host`; {} when there is nothing to say."""
    contexts, reasons, messages, block = [], [], [], False
    for name, answer in answers:
        for key in answer:
            if key not in KNOWN:
                say("%s: %s is left out" % (name, key))
        specific = answer.get("hookSpecificOutput")
        if isinstance(specific, dict):
            for key in specific:
                if key not in ("hookEventName", "additionalContext"):
                    say("%s: hookSpecificOutput.%s is left out" % (name, key))
            context = specific.get("additionalContext")
            if isinstance(context, str) and context.strip():
                contexts.append(context.strip())
        if answer.get("decision") == "block":
            block = True
            reason = answer.get("reason")
            if isinstance(reason, str) and reason.strip():
                reasons.append(reason.strip())
        elif "decision" in answer:
            say("%s: decision %r is left out" % (name, answer.get("decision")))
        message = answer.get("systemMessage")
        if isinstance(message, str) and message.strip():
            messages.append(message.strip())
    out = {}
    if block:
        out["decision"] = "block"
        if event in HOSTS[host]["context_in_reason"]:
            reasons, contexts = reasons + contexts, []
        if reasons:
            out["reason"] = "\n\n".join(reasons)
    if contexts:
        out["hookSpecificOutput"] = {"hookEventName": event, "additionalContext": "\n\n".join(contexts)}
    if messages:
        out["systemMessage"] = "\n".join(messages)
    return out


def run(payload, event, scripts, host, args=(), budget=None, folder=HOOKS, clock=time.monotonic):
    """Runs `scripts` in order on `payload` (bytes) for `event` and returns their merged answer. Each script is (file
    name in `folder`, seconds); `budget` is the seconds the host allows, by default the sum of the scripts' seconds."""
    if host not in HOSTS:
        raise ValueError("unknown host %r" % (host,))
    scripts = list(scripts)
    if budget is None:
        budget = sum(seconds for _, seconds in scripts)
    start = clock()
    answers = []
    for i, (name, seconds) in enumerate(scripts):
        if budget - (clock() - start) + GRACE < seconds:
            say("out of time; skipped %s" % ", ".join(n for n, _ in scripts[i:]))
            break
        path = os.path.join(folder, name)
        if not os.path.isfile(path):
            say("%s is not in %s" % (name, folder))
            continue
        answer = answer_of(run_script(path, payload, args))
        if answer:
            answers.append((name, answer))
    return merge(answers, event, host)


def main(table, host, argv=None, budget=None, folder=HOOKS):
    """The entry point for an extension's own entry script, run as `<entry> [<data directory>]` with the event on
    standard input. `table` maps an event name (hook_event_name) to [(script file name, seconds)]; `host` is "claude"
    or "codex"; `budget` goes to run()."""
    args = list(sys.argv if argv is None else argv)[1:]
    try:
        payload = sys.stdin.buffer.read()
        event = json.loads(payload.decode("utf-8")).get("hook_event_name")
    except Exception:
        return 0
    scripts = table.get(event) if isinstance(event, str) else None
    if not scripts:
        return 0
    if args:
        use_bytecode_cache(args[0])
    out = run(payload, event, scripts, host, args, budget, folder)
    if out:
        print(json.dumps(out))
    return 0


def selftest():
    import shutil
    import tempfile

    failures = []

    def check(label, cond):
        print(("PASS " if cond else "FAIL ") + label)
        if not cond:
            failures.append(label)

    tmp = tempfile.mkdtemp()
    scripts = {
        "context.py": 'import json, sys\n'
                      'import hr_shared\n'
                      'hr_shared.seen.append(sys.argv[1:])\n'
                      'def main():\n'
                      '    event = json.loads(sys.stdin.buffer.read().decode("utf-8"))\n'
                      '    print(json.dumps({"hookSpecificOutput": {"hookEventName": "X", "additionalContext": "A " + event["say"]}}))\n'
                      '    return 0\n',
        "meddles.py": 'import os, sys\n'
                      'import hr_shared\n'
                      'def main():\n'
                      '    sys.argv.append("extra")\n'
                      '    sys.path.insert(0, "/nowhere")\n'
                      '    os.environ["HOOK_RUNNER_SELFTEST"] = "set"\n'
                      '    os.chdir(os.path.dirname(os.path.abspath(__file__)))\n'
                      '    sys.stdin = None\n'
                      '    print("not JSON")\n',
        "raises.py": 'def main():\n    raise ValueError("broken")\n',
        "exits.py": 'import sys\nprint("{}")\ndef main():\n    print(\'{"systemMessage": "lost"}\')\n    sys.exit(3)\n',
        "broken.py": 'import no_such_module_here\n',
        "blocks.py": 'import json\ndef main():\n    print(json.dumps({"decision": "block", "reason": "R1"}))\n',
        "both.py": 'import json\n'
                   'def main():\n'
                   '    print(json.dumps({"decision": "block", "reason": "R2", "systemMessage": "M",\n'
                   '                      "hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "C"}}))\n',
        "guard.py": 'import json\n'
                    'def main():\n'
                    '    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny"}}))\n',
        "hr_shared.py": 'seen = []\n',
        "cached.py": 'def main():\n    return 0\n',
    }
    saved_err = sys.stderr
    try:
        for name, body in scripts.items():
            with open(os.path.join(tmp, name), "w", encoding="utf-8") as fh:
                fh.write(body)
        sys.path.insert(0, tmp)
        data = os.path.join(tmp, "data")
        payload = json.dumps({"hook_event_name": "Stop", "say": "hello"}).encode("utf-8")
        before = (list(sys.argv), list(sys.path), dict(os.environ), os.getcwd(), sys.stdin, sys.stdout)
        sys.stderr = io.StringIO()
        got = run(payload, "Stop", [(n, 5) for n in ("context.py", "meddles.py", "raises.py", "exits.py", "broken.py",
                                                     "missing.py", "context.py", "guard.py", "blocks.py", "both.py")],
                  "claude", [data], folder=tmp)
        said = sys.stderr.getvalue()
        sys.stderr = saved_err
        check("a script that raises, exits, fails to import or is missing does not stop the ones after it",
              got.get("reason") == "R1\n\nR2")
        check("the contexts are joined in the scripts' order, under one hookSpecificOutput named for the event",
              got.get("hookSpecificOutput") == {"hookEventName": "Stop", "additionalContext": "A hello\n\nA hello\n\nC"})
        check("each script gets the data directory as its argument, and a module two scripts import is loaded once",
              __import__("hr_shared").seen == [[data], [data]])
        check("output that is not JSON, and the output of a script that exits, are left out",
              got.get("systemMessage") == "M")
        check("each failure is one line on standard error, naming the script",
              all(s in said for s in ("raises.py failed: ValueError: broken", "exits.py exited (3)",
                                      "broken.py failed:", "missing.py is not in",
                                      "guard.py: hookSpecificOutput.permissionDecision is left out")))
        check("sys.argv, sys.path, os.environ, the current directory and the standard streams are put back",
              (list(sys.argv), list(sys.path), dict(os.environ), os.getcwd(), sys.stdin, sys.stdout) == before)
        codex = run(payload, "Stop", [("context.py", 5), ("blocks.py", 5), ("both.py", 5)], "codex", [data], folder=tmp)
        check("Codex's Stop carries the contexts in the reason, after the reasons",
              codex == {"decision": "block", "reason": "R1\n\nR2\n\nA hello\n\nC", "systemMessage": "M"})
        claude = run(payload, "Stop", [("context.py", 5), ("blocks.py", 5)], "claude", [data], folder=tmp)
        check("Claude Code's keeps them beside the block",
              claude == {"decision": "block", "reason": "R1",
                         "hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "A hello"}})
        sys.stderr = io.StringIO()
        check("when no script answers, the answer is {}", run(payload, "Stop", [("raises.py", 5)], "codex", [data], folder=tmp) == {})
        check("and with the budget at the scripts' sum, the first one runs", "out of time" not in sys.stderr.getvalue())
        sys.stderr = saved_err

        times = iter([0, 0, 7, 12])
        sys.stderr = io.StringIO()
        late = run(payload, "Stop", [("blocks.py", 5), ("context.py", 5), ("both.py", 5)], "claude", [data],
                   folder=tmp, clock=lambda: next(times))
        said = sys.stderr.getvalue()
        sys.stderr = saved_err
        check("a script that needs more of the budget than is left is skipped, and so are those after it",
              late.get("reason") == "R1" and late.get("hookSpecificOutput", {}).get("additionalContext") == "A hello"
              and "out of time; skipped both.py" in said)

        prefix, writes = getattr(sys, "pycache_prefix", None), sys.dont_write_bytecode
        try:
            used = use_bytecode_cache(data)
            if sys.version_info >= (3, 8):
                check("on Python 3.8 and later bytecode goes to the data directory's pycache folder",
                      used and sys.pycache_prefix == os.path.join(data, CACHE_DIR) and not sys.dont_write_bytecode)
                run(payload, "Stop", [("cached.py", 5)], "claude", [data], folder=tmp)
                cached = [f for _, _, files in os.walk(os.path.join(data, CACHE_DIR)) for f in files]
                beside = os.listdir(os.path.join(tmp, "__pycache__")) if os.path.isdir(os.path.join(tmp, "__pycache__")) else []
                check("  and a script run after that leaves its bytecode there, not beside it",
                      any(f.startswith("cached.") for f in cached) and not any(f.startswith("cached.") for f in beside))
            else:
                check("before Python 3.8 bytecode is left as it is", not used)
            check("a data directory that is not absolute leaves it alone", not use_bytecode_cache("data"))
        finally:
            if sys.version_info >= (3, 8):
                sys.pycache_prefix = prefix
            sys.dont_write_bytecode = writes
    finally:
        sys.stderr = saved_err
        if tmp in sys.path:
            sys.path.remove(tmp)
        sys.modules.pop("hr_shared", None)
        shutil.rmtree(tmp, ignore_errors=True)
    if failures:
        print("%d checks failed" % len(failures))
        return 1
    print("all checks pass")
    return 0


if __name__ == "__main__":
    sys.exit(selftest() if sys.argv[1:2] == ["--selftest"] else 0)
