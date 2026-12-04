#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/claude/steward-peek.py; sync-shared.js copies it, so edit it there.

"""Print one conversation's state, open plan rows and latest reply text, for a steward.

    python3 steward-peek.py <session id> [<plugin data directory>]
    python3 steward-peek.py --said <session id> [<plugin data directory>]

Prints the conversation's title and who set it, from the title record beside its plan (plan_common.read_title), its
state from Claude Code's session records, its plan's open rows with the questions it has for the user, and the text it
wrote after the user's last message, without tool calls, tool output or thinking.

--said prints the user's latest messages in that conversation instead, oldest first, each with its time: what was
typed into it, also while a turn ran, and not messages from other sessions or notices, nor a message another
conversation sent through Agent Plus, whose first line says so (messaging.is_message). A message a steward sent there
is marked with the steward's name: one sent for the user, and a lead's hand-over note or a new lead's first message,
whose first line Claude Code Plus writes (peeking.LEAD_LINE). A steward checks a handoff against them. Read-only.

For another agent's conversation, whose key is "<source id>:<session id>" (steward_table.py), the state comes from
Agent Plus's attention files (agent_states.py) and the plan from the path the Supervisor panel recorded in stewards.json.
The latest reply and --said come from <session id>.reply.json, which its agent writes beside that plan at the end of
each turn: { format, at, lastUserAt, said: [{ text, at }], reply }.

The reading is peeking.peek(), which the supervisor tools of Codex Plus and OpenCode Agent Plus call as well.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import plan_agent as A  # noqa: E402
from peeking import peek  # noqa: E402
import steward_table  # noqa: E402

USAGE = "usage: steward-peek.py <session id> [<plugin data directory>] | --said <session id> [<plugin data directory>]\n"


def main(argv):
    caller = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
    if len(argv) in (3, 4) and argv[1] == "--said" and steward_table.managed_id(argv[2]):
        print(peek(caller, argv[2], said=True, data=argv[3] if len(argv) > 3 else A.FALLBACK))
        return 0
    if len(argv) < 2 or not steward_table.managed_id(argv[1]):
        sys.stderr.write(USAGE)
        return 2
    print(peek(caller, argv[1], data=argv[2] if len(argv) > 2 else A.FALLBACK))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
