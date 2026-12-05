#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/message.py; sync-shared.js copies it, so edit it there.

"""List the other conversations, or send one of them a message, through Agent Plus.

  message.py list
  message.py send --to <source id>:<session id> <<'EOF'
  The message
  EOF

The sender is the conversation the agent names in plan_agent.SELF_ENV, and Agent Plus asks that agent's extension
whether this conversation ran the command with that text before it sends anything, so a conversation can send only as
itself. messaging.request_message() writes the request and waits for the answer; this prints what came of it, and exits
0 when the list was given or the message was sent or put in the other conversation's input box, 2 when it is used
wrongly, and 1 otherwise.
"""
import os
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import AGENT, SELF_ENV  # noqa: E402
from messaging import describe, request_message  # noqa: E402

USAGE = "usage: message.py list | message.py send --to <source id>:<session id> < message"
# How a conversation that runs this command sends a message on Agent Plus's channel.
HOW = "message.py send --to %s"
DONE = ("listed", "submitted", "drafted")


def main(argv):
    args = argv[1:]
    if not args or args[0] not in ("list", "send"):
        print(USAGE)
        return 2
    kind, rest = args[0], args[1:]
    to = ""
    if kind == "send":
        if len(rest) != 2 or rest[0] != "--to" or not rest[1].strip():
            print(USAGE)
            return 2
        to = rest[1]
    elif rest:
        print(USAGE)
        return 2
    if not SELF_ENV:
        print("Not done: %s does not say which conversation runs a command; use its tool for messages instead." % AGENT)
        return 1
    session = os.environ.get(SELF_ENV, "")
    if not session:
        print("Not done: %s does not say which conversation runs this command (%s is not set)." % (AGENT, SELF_ENV))
        return 1
    text = sys.stdin.buffer.read().decode("utf-8", "replace") if kind == "send" else ""
    got = request_message(kind, session, to=to, text=text.strip("\n"), via="command")
    print(describe(got, HOW))
    return 0 if got.get("outcome") in DONE else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
