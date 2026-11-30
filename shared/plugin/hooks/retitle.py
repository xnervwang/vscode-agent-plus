#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/retitle.py; sync-shared.js copies it, so edit it there.

"""Rename the conversation that runs this command, or note a new title to suggest to the user.

  retitle.py [--asked] [DATA_DIR] <<'EOF'
  New title
  EOF
  retitle.py --suggest [DATA_DIR] <<'EOF'
  New title
  Why the title should change, on one or more lines
  EOF

The conversation is the one the agent names in plan_agent.SELF_ENV, so a conversation can rename only itself.

Without --suggest the new title is standard input. plan_common.check_title checks it first: it is refused while the
user's title stands, within a day of the last rename by the conversation or a supervisor, for a width over
plan_common.TITLE_WIDTH, and for a date, a percentage or a word about progress. With --asked, for a rename the user asked
for in this turn, only the width counts, and the window renames only when the user's latest message in the
conversation came shortly before. Then plan_common.request_retitle asks the window. Prints what came of it, and exits 0
when the title was changed and 1 when it was not.

--suggest renames nothing. It records the title, the first line of standard input, and the reason, the lines after it,
in this conversation's titling record (plan_common.note_suggestion), and says to put the suggestion to the user once.
The title is checked by its words alone, and is refused when it is the current title or was suggested already. Exits 0
when it was recorded and 1 when it was not.
"""
import os
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = True
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import (AGENT, SELF_ENV, data_dir, note_suggestion, read_title, request_retitle, title_fault,  # noqa: E402
                       title_plan, title_rule, utc_minute)

SAID = {
    "done": "Renamed: the conversation is now titled %(title)r.",
    "refused": "Not renamed: %(reason)s.",
    "failed": "Not renamed: %(reason)s.",
    "untaken": "Not renamed: %(reason)s. The title changes only through a VS Code window that shows %(agent)s conversations.",
    "unclear": "Unclear whether it was renamed: %(reason)s.",
}
# Added to a refusal while the user's title stands.
SUGGEST = " Record the suggestion first with retitle.py --suggest, the title on the first line and the reason after it."
NOTED = ('Not renamed: "%s" is recorded as a suggestion. Suggest it to the user in your reply, saying why; if the user '
         "agrees, run retitle.py --asked with it.")
NOTED_AGAIN = 'Not noted: "%s" was suggested here already, at %s; do not suggest it again.'
BOTH = ("Not renamed: asked and suggest do not go together: a title the user asked for is set, a suggestion is only "
        "recorded.")
FLAGS = ("--asked", "--suggest")
USAGE = "usage: retitle.py [--asked | --suggest] [DATA_DIR] < title (with --suggest, the reason on the lines after it)"


def suggest(session, directory, lines):
    title = " ".join(lines[0].split()) if lines else ""
    why = "\n".join(lines[1:]).strip()
    if not title:
        print("Not noted: nothing on standard input.")
        return 1
    if not why:
        print("Not noted: give the reason on the lines after the title.")
        return 1
    fault = title_fault(title)
    if fault:
        print("Not noted: %s." % fault)
        return 1
    plan = title_plan(session, directory)
    was = (read_title(plan) or {}).get("title", "")
    if " ".join(was.split()) == title:
        print('Not noted: "%s" is the title already.' % title)
        return 1
    try:
        earlier = note_suggestion(plan, session, was, title, why, latest=False)
    except OSError as e:
        print("Not noted: the titling record could not be written (%s)." % e)
        return 1
    if earlier:
        print(NOTED_AGAIN % (title, utc_minute(earlier["at"]) if earlier["at"] else "an unrecorded time"))
        return 1
    print(NOTED % title)
    return 0


def main():
    flags = [a for a in sys.argv[1:] if a.startswith("--")]
    if any(f not in FLAGS for f in flags):
        print(USAGE)
        return 2
    if len(set(flags)) > 1:
        print(BOTH)
        return 2
    sys.argv[1:] = [a for a in sys.argv[1:] if not a.startswith("--")]
    asked, suggesting = "--asked" in flags, "--suggest" in flags
    done = "noted" if suggesting else "renamed"
    if not SELF_ENV:
        print("Not %s: %s does not say which conversation runs a command; use the set_title tool instead." % (done, AGENT))
        return 1
    session = os.environ.get(SELF_ENV, "")
    if not session:
        print("Not %s: %s does not say which conversation runs this command (%s is not set)." % (done, AGENT, SELF_ENV))
        return 1
    directory = data_dir()
    text = sys.stdin.buffer.read().decode("utf-8", "replace").strip()
    if suggesting:
        return suggest(session, directory, text.splitlines())
    got = request_retitle(session, text, directory=directory, via="command", asked=asked)
    said = SAID.get(got["outcome"], SAID["failed"]) % dict(got, agent=AGENT)
    rule = None if asked else title_rule(read_title(title_plan(session, directory)))
    print(said + (SUGGEST if got["outcome"] == "refused" and rule and rule[0] == "user" else ""))
    return 0 if got["outcome"] == "done" else 1


if __name__ == "__main__":
    sys.exit(main())
