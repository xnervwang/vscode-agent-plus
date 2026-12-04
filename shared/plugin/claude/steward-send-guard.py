#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/claude/steward-send-guard.py; sync-shared.js copies it, so edit it there.

"""PreToolUse hook on SendMessage: refuses a steward's message to a conversation that another steward leads, or that
has no lead, and any message between two Claude Code conversations that have sent each other as many in a row as Agent
Plus allows. steward-relay.py is refused at the window for the same reason; SendMessage reaches the other session
directly, so it is refused here, before the call.

SendMessage takes as its recipient the name of a running Claude Code session, with " [ref]" after it when two share
the name, "uds:" and the session's messaging socket, or a session id. Each running session keeps a record in
~/.claude/sessions/<pid>.json with its "name", "sessionId" and "messagingSocketPath". The steward rule denies a call only
when this conversation is a steward and every live session the recipient names is on some steward's list
(steward_table.py) and is not led by this steward. Any other recipient is let through: a subagent, a teammate, "main",
a session on another machine, a name that no record has, or a name two sessions share when not both are managed. So is
any call from a conversation that is not a steward.

The limit applies to every call that names exactly one other session, a live one by its name or socket or any one by its
session id: the pair's count in Agent Plus's messages/pairs.json (messaging.count_message), the same count Agent Plus
keeps for its own channel. A call over the limit is denied; any other is counted. The count of a pair starts again once
the user writes in either conversation: the time comes from the attention files Agent Plus's windows write and from each
conversation's transcript, read by the same rules as steward-peek.py --said, so a message from another conversation and
a notice do not count as the user's.
"""

import datetime
import importlib.util
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_common import data_dir, read_payload  # noqa: E402
from proc_alive import alive  # noqa: E402
import messaging  # noqa: E402
import steward_table  # noqa: E402

CLAUDE = steward_table.CLAUDE

# A name two sessions share, followed by the " [ref]" that SendMessage adds to tell them apart.
REF = re.compile(r"^(.*\S)\s*\[[0-9a-f]{6,12}\]$")


def claude_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def sessions():
    """The records of the running Claude Code sessions: (name, session id, messaging socket), the id in lower case."""
    out = []
    folder = os.path.join(claude_dir(), "sessions")
    try:
        names = [n for n in os.listdir(folder) if n.endswith(".json") and n[:-5].isdigit()]
    except OSError:
        return out
    for name in names:
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as fh:
                rec = json.load(fh)
        except (OSError, ValueError):
            continue
        if not isinstance(rec, dict) or not isinstance(rec.get("pid"), int) or not alive(rec["pid"]):
            continue
        sid = str(rec.get("sessionId") or "").lower()
        if steward_table.UUID.match(sid):
            out.append((str(rec.get("name") or ""), sid, str(rec.get("messagingSocketPath") or "")))
    return out


def recipients(to, found):
    """The session ids of the live sessions that `to` names."""
    to = str(to or "").strip()
    if steward_table.UUID.match(to.lower()):
        return [to.lower()]
    if to.startswith("uds:"):
        return [sid for _, sid, socket in found if socket and socket == to[len("uds:"):]]
    m = REF.match(to)
    want = " ".join((m.group(1) if m else to).split()).casefold()
    return [sid for name, sid, _ in found if want and " ".join(name.split()).casefold() == want]


def _peek():
    """steward-peek.py as a module, for how it reads the user's messages in a transcript."""
    spec = importlib.util.spec_from_file_location("steward_peek", os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                                                "steward-peek.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def typed_at(sid, path=None):
    """When the user last wrote in Claude Code conversation `sid`, by its transcript, in epoch milliseconds, or 0."""
    try:
        peek = _peek()
        path = path or peek.transcript(sid)
        found = peek.said(path) if path else []
        if not found or not found[-1][0]:
            return 0
        at = datetime.datetime.strptime(found[-1][0], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
        return int(at.timestamp() * 1000)
    except Exception:
        return 0


def user_at(sid, path=None):
    """The later of last_user_at() from the attention files and typed_at() from the transcript."""
    return max(messaging.last_user_at("%s:%s" % (CLAUDE, sid)), typed_at(sid, path))


def over_limit(me, other, names, transcript=None):
    """Why the message from `me` to `other` (live Claude Code sessions) is over the limit, or "" once it is counted."""
    counted, n, limit = messaging.count_message("%s:%s" % (CLAUDE, me), "%s:%s" % (CLAUDE, other),
                                                max(user_at(me, transcript), user_at(other)))
    if counted:
        return ""
    return "Not sent: %s." % messaging.limit_reason(n, limit, names.get(other) or other)


def listed(table, key):
    """Whether some steward has `key` on its list, so that a window gives it a lead."""
    return any(steward_table.on_list(table, s, key) for s in table) and key not in table


def reason(table, me, key):
    """Why steward `me` may not send to `key` with SendMessage, or ""."""
    if not listed(table, key):
        return ""
    lead = steward_table.lead_of(table, key)
    if lead == me:
        return ""
    title = steward_table.title_of(table, key) or key
    if lead:
        why = '"%s" is led by %s' % (title, steward_table.name_of(table, lead)) + (
            "; you observe it" if steward_table.on_list(table, me, key) else "")
    else:
        why = '"%s" has no lead supervisor now' % title
    return ("Not sent: %s. A supervisor sends nothing with SendMessage to a conversation it does not lead. Read it with "
            "steward-peek.py, and to act on it run steward-relay.py --take-lead %s --ask and ask the user." % (why, key))


def main():
    try:
        payload = read_payload()
    except Exception:
        return 0
    if not isinstance(payload, dict) or payload.get("tool_name") != "SendMessage":
        return 0
    args = payload.get("tool_input")
    me = str(payload.get("session_id") or "").lower()
    if not isinstance(args, dict) or not steward_table.UUID.match(me):
        return 0
    found = sessions()
    ids = recipients(args.get("to"), found)
    table = steward_table.read(data_dir())
    why = [reason(table, me, sid) for sid in ids] if me in table else []
    denied = why[0] if why and all(why) else ""
    if not denied and len(set(ids)) == 1 and ids[0] != me:
        denied = over_limit(me, ids[0], {sid: name for name, sid, _ in found}, payload.get("transcript_path"))
    if not denied:
        return 0
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": payload.get("hook_event_name", "PreToolUse"),
        "permissionDecision": "deny",
        "permissionDecisionReason": denied,
    }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
