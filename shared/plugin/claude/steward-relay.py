#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/claude/steward-relay.py; sync-shared.js copies it, so edit it there.

"""A steward's requests for the conversations it manages.

    python3 steward-relay.py <session id> [<plugin data directory>] <<'EOF'
    <the message, worded for that conversation>
    EOF
    python3 steward-relay.py --rename <session id or key> [--said-at <time>] [<plugin data directory>] <<'EOF'
    <the new title>
    EOF
    python3 steward-relay.py --suggest-title <session id or key> [<plugin data directory>] <<'EOF'
    <the title to suggest>
    <why, on one or more lines>
    EOF
    python3 steward-relay.py --close [--confirmed] <session id> [<plugin data directory>]
    python3 steward-relay.py --open <folder> [--temp] [<plugin data directory>] <<'EOF'
    <the new conversation's first message>
    EOF
    python3 steward-relay.py --resume <session id> [<plugin data directory>] [<<'EOF'
    <a message for it, sent once it is open>
    EOF]
    python3 steward-relay.py --windows [<plugin data directory>]
    python3 steward-relay.py --handoff [<plugin data directory>] <<'EOF'
    <the user's words, where they should go, and why>
    EOF
    python3 steward-relay.py --take-lead <session id or key> --ask [<plugin data directory>]
    python3 steward-relay.py --take-lead <session id or key> [<plugin data directory>]
    python3 steward-relay.py --hand-over <session id or key> [<plugin data directory>] <<'EOF'
    <a short note for it: what you had asked of it, and who takes over>
    EOF
    python3 steward-relay.py --take <session id, key or exact title> [<plugin data directory>]
    python3 steward-relay.py --drop <session id, key or exact title> [<plugin data directory>]
    python3 steward-relay.py --all on|off [<plugin data directory>]
    python3 steward-relay.py --new on|off [<plugin data directory>]
    python3 steward-relay.py --archive <session id> [<session id> ...] [<plugin data directory>]
    python3 steward-relay.py --transfer <session id> <session id or key> [...] [--said-at <time>] [<plugin data directory>]
    python3 steward-relay.py --draft <session id or key> <row> [<plugin data directory>] <<'EOF'
    <the answer you suggest, worded as the user would send it>
    EOF

Run from the steward conversation: its session id comes from CLAUDE_CODE_SESSION_ID. Claude Code Plus types the
message into that conversation's input in the VS Code window that has it open and sends it, so it arrives as the
user's own message, approvals included, after a first line naming this steward. The window first looks for this
command in the steward's transcript, so give the message in a here-document as above.

Of the stewards that manage a conversation, only its lead acts on it: sends it messages, renames, closes, resumes or
archives it. The others observe it. Each request carries the conversation's current lead term from stewards.json
(steward_table.py) and a sequence number that follows the requests for it already in the relay folder. It is written
as <id>.v4.json, which windows of older builds ignore. The window checks again right before it acts, and refuses a
request when this steward does not lead the conversation or the lead changed after the request was written; the script
prints the window's reason. When another steward already leads the conversation, the script refuses before it writes a
request.

--take-lead <key> --ask is for an observer the window refused: the window records the request and replies with a question for
the user. The script prints it and tells this steward to ask the user exactly that and end the turn. Only when the user's
next message clearly agrees, run --take-lead <key> without --ask. If the lead is open in a window, the window asks it
to hand the conversation over; otherwise this steward leads it at once. --hand-over <key> is run by the lead the user
agreed to replace, with a short note on standard input: the window sends it to the conversation after a first line of
its own, and the other steward leads the conversation from then on.

--rename gives the conversation a new title, once plan_common.check_title passes it: a rename is refused while the user's
title stands, within a day of the last rename by the conversation or a supervisor, for a title wider than
plan_common.TITLE_WIDTH, and for a date, a percentage or a word about progress in it. A rename the user asked for takes
--said-at with the time steward-peek.py --said <this steward's session id> prints for the user's message; it is held
only to the width, and the request carries "asked" and "saidAt" for the window to check that message as it does for
--transfer. When this steward renamed or suggested a title less than 30 minutes before, the script says so and to ask
the user first, and still renames. A rename the user did not ask for is recorded as this steward's latest in its
titling record (plan_common.note_renamed).

--suggest-title renames nothing: it checks the title, the first line of standard input, by its words alone, and records
it with the reason, the lines after it, in this steward's titling record (plan_common.note_suggestion), with the same
30-minute note. The same title for the same conversation is recorded once. It exits 0 when it was recorded.

--close closes its editor tab; the conversation is not deleted and can be
opened again from the session list. A conversation that is working, waiting for an answer or running background work is
closed only with --confirmed. --open starts a new conversation in the VS Code window whose first folder is <folder>,
sends it the message and prints its session id, or says that no window has the folder open. This steward leads the
conversation it opens. With --temp the new conversation is temporary: the session list does not show it, and once it is
closed Agent Plus deletes it from disk after a grace period. Use it for one-off work; an existing conversation cannot be
made temporary from here.
--windows prints the open windows and their folders.

--resume opens a conversation that no window shows, in an editor tab of the VS Code window whose first folder is the one
Claude Code keeps the conversation under, since Claude Code finds a window's stored conversations only there, and then
sends it the message, if one is given. It is not done while a window shows the conversation or another process runs it;
it says which. Only its lead resumes a conversation; one with no lead any steward may resume, and then leads it. A
conversation opened with --open or --resume is ticked for this steward in the Supervisor panel; the printed answer
mentions the tick.

--handoff is run from a conversation a steward manages, not from the steward: it gives its lead something the
conversation thinks belongs elsewhere, and the lead gets it as a notice, not as the user's words. It is refused when no
steward leads the conversation or its lead is not open in a VS Code window. --to and --anyway are gone; the script says
so.

--take and --drop tick or untick one conversation for this steward in the Supervisor panel, named by its session id, its
key, or its exact title (in a here-document instead, when it is awkward in a command line). --all turns "All, including
new ones" on or off, and --new "New conversations". The window that shows the steward makes the change only when the
latest message before this command in the steward conversation is one the user typed there; otherwise it prints why.

--archive <session id> [<session id> ...] [<plugin data directory>] asks the window showing the steward to archive the
named conversations in Agent Plus's session list. You can also give the session ids one per line in a here-document.
Give at most 50 per command; run it again for more. The window acts only when the user asked for the archive: the
latest message before the command must be one the user typed in the steward conversation, not a message from another
session, a notice or a handoff, and the command must not come from a subagent. It archives only conversations this
steward leads, and skips any that is working, waiting for the user or running background work, or that another process
runs while the window cannot see its state. Archiving requires an Agent Plus version with the archive interface and
affects only the session lists of projects open in VS Code windows on this machine. As with Archive on a row, the
conversation leaves its group and is unpinned. It can still be opened and run, and the user can unarchive it from the
list. The script prints one line per conversation: "Archived: ..." or "Not archived: ...: <reason>". It exits 0 only if
all were archived.

--transfer <target session id> <session id or key> [<session id or key> ...] [--said-at <time>] asks the window showing
this steward to move up to 100 conversations, the most a steward's list holds, to the target Claude Code conversation. A
here-document can supply one session id or key per line. The window moves the conversations on this steward's list that
this steward leads or that have no lead. It skips the target itself and other stewards. If another steward leads a
conversation, the script prints which one. The window unticks the moved conversations for this steward and ticks them
for the target in the Supervisor panel. The target becomes the lead for the moved conversations and is the only steward
that acts on them. Any other steward with a moved conversation on its list only observes that conversation. If the
target becomes a steward, it leaves all lists it was on. With "All, including new ones" on, the moved conversations stay
off this steward's list until the user turns the switch off and on again or this steward takes one back with --take.
"New conversations" does not add them back either. The window requires a request the user typed in this steward's
conversation no more than 30 minutes before the command. By default it uses the latest message typed there by the user;
--said-at selects the request by the time steward-peek.py --said <this steward's session id> prints for it. The window
skips Claude Code Plus notices and messages from other sessions that arrive after the user's request. Only that request
can authorize the move. The script prints the user's message, one "Moved: ..." or "Not moved: ...: <reason>" line per
conversation, then a line saying the target leads the moved conversations. It exits 0 only if all were moved. Claude
Code Plus sends the target one notice listing the moved conversations. The target's first message to each starts with a
line saying this steward handed it over at the user's request.

--draft <session id or key> <row> [<plugin data directory>] reads a suggested answer from standard input and asks the
VS Code window that shows this steward to put it in Agent Plus's Answer view as a draft for the question on that row,
given by its number in the conversation's work plan, such as 3 or 2.1. It prints the window's reply and exits 0 only if
the window drafted the answer. If no window showing this steward takes the request, the script prints that none did.

A key "<source id>:<session id>" (steward_table.py) names another agent's conversation, which takes only a plain
message and --rename from its lead, and --take-lead, --hand-over and --suggest-title. The request goes to Agent Plus
through the window that shows the steward, and Agent Plus sends the message as the user's in the window where the
conversation is open. Agent Plus refuses it while the conversation waits for the user to approve a tool or answer a
question. A rename request carries "source", the key's source id, and the window passes it to Agent Plus's rename().

Prints what happened and exits 0 when it was done, 1 otherwise.
"""

import glob
import json
import os
import re
import sys
import time
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import SESSION_NAME, listed, write_atomic  # noqa: E402
from plan_common import (check_title, epoch, note_renamed, note_suggestion, open_tail, read_title,  # noqa: E402
                         recent_titling, title_fault, title_rule, utc_minute)
import plan_agent as A  # noqa: E402
import steward_table  # noqa: E402

RELAY_DIR = "relay"
# Claude Code Plus stops taking a request after 60 seconds; the answer panel waits up to 15 seconds for a send.
WAIT_SECONDS = 40
OPEN_WAIT_SECONDS = 50
# A resume waits for a tab to show the conversation (30 seconds), for a long one to load (up to 3 minutes) and then for
# it to take the message (20 seconds more). The script waits less, to stay inside a tool call's time; the window goes on.
RESUME_WAIT_SECONDS = 110
# Up to 5 seconds until a window's next pass takes the request, up to 6.5 more to find the steward's call, and about
# 40 for Agent Plus's deliver() to settle.
OTHER_WAIT_SECONDS = 55
TAIL_BYTES = 256 * 1024
SAID = {
    "submitted": "Sent: it was typed into the conversation's message input and sent as the user's message.",
    "notReceived": "Not sent",
    "uncertain": "Unclear whether it was sent",
    "refused": "Not sent",
    # The panel did not answer, so Claude Code Plus keeps the message to send it once the panel does (src/relay.js).
    "queued": "Queued, not sent yet",
}
DROPPED = "Your earlier message to it, kept unsent until its panel answered, is dropped, since this one came after it: %s."
SENT_OTHER = "Sent: it reached the conversation as the user's message."
DRAFTED = "Not sent: the text was left in the conversation's message input as a draft."
NO_ACTIONS = ("Not done: a supervisor can only send plain messages to %(label)s conversations and rename them; the user "
              "closes or reopens one in %(label)s.")
# Printed before a rename or a title suggestion that comes less than 30 minutes after this steward's last one.
SOON = ("Your last rename or title suggestion was %s ago. Within 30 minutes of one, ask the user in your reply before "
        "you rename or suggest another, and do so only once they agree.")
# Added to a refusal while the user's title stands.
SUGGEST_FIRST = (" Record it first with steward-relay.py --suggest-title %s, the title on the first line and the reason "
                 "after it. Once the user agrees, rename with --rename %s --said-at <the time of their message>.")
SUGGESTED = ('Not renamed: "%s" is recorded as a suggestion for %s. Suggest it to the user once in your reply, saying '
             "why; if the user agrees, rename it with --rename %s --said-at <the time steward-peek.py --said <your session "
             "id> gives for their message>.")


WINDOWS_DIR = steward_table.WINDOWS_DIR
FLAGS = ("--rename", "--close", "--open", "--resume", "--handoff", "--take", "--drop", "--all", "--new", "--archive",
         "--take-lead", "--hand-over", "--transfer", "--draft", "--suggest-title")
ROW = re.compile(r"^[0-9]+(\.[0-9]+)*$")
# Agent Plus archives at most this many in one call.
ARCHIVE_MAX = 50
TRANSFER_MAX = steward_table.MAX_MANAGED
LIST = ("--take", "--drop", "--all", "--new")
SWITCHES = ("--all", "--new")
# Each takes the next argument.
VALUED = SWITCHES
MODIFIERS = ("--confirmed", "--windows", "--ask", "--temp")
# Flags this script no longer takes, without their "--", each with the reason printed when one is passed.
GONE = {
    "anyway": "only a conversation's lead sends it messages",
    "to": "a hand-off always goes to the conversation's lead supervisor",
}
# Windows of older builds take only <id>.json, so they never run a request that carries a lead term.
REQUEST_SUFFIX = ".v4.json"
RESULT_SUFFIX = ".result.json"
TICKED = " It is now ticked for you in the Supervisor panel."
TEMPORARY = " It is a temporary conversation: the session list does not show it, and it is deleted from disk a while after it is closed."
NOT_TEMPORARY = " It could not be made temporary (%s)."
LEADS = " You are its lead supervisor."
DONE = {
    "--rename": "Renamed.",
    "--close": "Closed: the conversation's tab was closed; it is not deleted and can be opened again from the session list.",
    "--open": "Opened: a new conversation was started and its first message sent.",
}
DRAFTED_HERE = ("Drafted: it is now the draft of that question in Agent Plus's Answer view, in the VS Code window that "
                "shows you. Nothing was sent; the user may change it and send it as their own answer. Tell the user in one "
                "line that it is there.")
DRAFT_NOT = {
    "kept": "Not drafted: the user has written their own answer to it there, and that stays.",
    "notAsked": "Not drafted: %s.",
}
HANDED = ("Handed off to your lead supervisor %s, marked as not from the user. Tell the user so in one sentence and leave "
          "the rest to the supervisor.")
NOT_HANDED = " Say in your reply where it seems to belong, so the user decides."
# A window of an older build shows the conversation but leaves a <id>.v4.json request alone.
OLD_BUILD = (' The VS Code window "%s" shows it but took no request; it may run an older build of Claude Code Plus, which does '
             "not take requests from this one. Ask the user to reload that window.")
HEAD_BYTES = 64 * 1024
CWD = re.compile(r'"cwd":"((?:[^"\\]|\\.)*)"')


windows = steward_table.open_windows


def window_lines(found):
    """The open windows and their folders, one line each, as --windows prints them."""
    return ["%s: %s" % (w.get("name") or "(untitled)", ", ".join(w.get("folders") or []) or "(no folder)") for w in found] \
        or ["No open VS Code window with Claude Code Plus was found."]


def claude_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def transcript(sid):
    hits = glob.glob(os.path.join(claude_dir(), "projects", "*", sid + ".jsonl"))
    return max(hits, key=os.path.getmtime) if hits else ""


def filed_under(name, folder):
    """Whether Claude Code keeps the conversations of `folder` in `name`, a folder under projects/. Claude Code names
    that folder by turning every character but a letter or digit into a hyphen, and past 200 characters it adds a hash
    of its own."""
    fold = (lambda t: t.lower()) if sys.platform in ("win32", "darwin") else (lambda t: t)
    want, name = fold(re.sub(r"[^a-zA-Z0-9]", "-", folder or "")), fold(name or "")
    if not want or not name:
        return False
    return name == want if len(want) <= 200 else name.startswith(want[:200] + "-")


def cwds(text):
    out = []
    for m in CWD.finditer(text):
        try:
            out.append(json.loads('"%s"' % m.group(1)))
        except ValueError:
            pass
    return out


def started_in(path):
    """The folder a conversation belongs to. Its records carry cwd values, and this returns the first one Claude Code
    would keep under the projects/ folder holding the transcript. A conversation resumed in another folder is
    copied there with its old records."""
    name = os.path.basename(os.path.dirname(path))
    try:
        with open(path, "rb") as fh:
            head = cwds(fh.read(HEAD_BYTES).decode("utf-8", "replace"))
    except OSError:
        return ""
    hit = next((c for c in head if filed_under(name, c)), "")
    tail = None if hit else open_tail(path)
    if tail is not None and tail.size > HEAD_BYTES:
        hit = next((c for line in tail.lines(TAIL_BYTES) for c in reversed(cwds(line)) if filed_under(name, c)), "")
    return hit or (head[0] if head else "")


def opens_here(path, w):
    """Whether Claude Code in window `w` finds the transcript at `path`: only under its first folder, or the home folder
    for a window with none."""
    folders = listed(w.get("folders"))
    first = folders[0] if folders else os.path.expanduser("~")
    name = os.path.basename(os.path.dirname(path))
    return filed_under(name, first) or filed_under(name, os.path.realpath(first))


def shows(w, sid):
    return sid in [str(s).lower() for s in listed(w.get("sessions"))]


stewards_table = steward_table.read
manages = steward_table.manages


def title(table, key):
    """How the window names conversation `key` in its reasons: the title the table records, else the key."""
    return steward_table.title_of(table, key) or key


def not_lead(table, me, key):
    """The window's reason for refusing what steward `me` asks of `key` when another steward leads it and `me` only
    observes it; "" when `me` leads it or does not manage it, or when the table as read now gives it no lead."""
    lead = steward_table.lead_of(table, key)
    if steward_table.role_of(table, me, key) != "observer" or not lead:
        return ""
    pending = (steward_table.lead_entry(table, key) or {}).get("pending") or {}
    old = steward_table.name_of(table, lead)
    if pending.get("to") == me:
        return '"%s" is being handed over from %s to you; send it nothing until a notice says you lead it.' % (title(table, key), old)
    return ('"%s" is led by %s; you observe it. To act on it, run steward-relay.py --take-lead %s --ask and ask the user.'
            % (title(table, key), old, key))


def resume_check(data, sid):
    """Why the conversation cannot be opened, as lines to print, or [] and the folder it was started in."""
    found = windows(data)
    showing = [w for w in found if shows(w, sid)]
    if showing:
        # A steward that observes it was told so before this check.
        managed = manages(stewards_table(data), os.environ.get("CLAUDE_CODE_SESSION_ID", "").lower(), sid)
        return ['Not done: it is already open in the VS Code window "%s"; a plain send reaches it there%s.'
                % (showing[0].get("name") or "(untitled)",
                   "" if managed else " once the user ticks it for this supervisor in the Supervisor panel")], ""
    path = transcript(sid)
    if not path:
        return ["Not done: no conversation with that session id was found under %s." % os.path.join(claude_dir(), "projects")], ""
    cwd = started_in(path)
    if not cwd:
        return ["Not done: its transcript does not say which folder it was started in."], ""
    if not any(opens_here(path, w) for w in found):
        return (["Not done: no open VS Code window has its folder, %s, as its first folder, and Claude Code opens a stored "
                 "conversation only in such a window; in any other it would start a new, empty one. Ask the user to open "
                 "that folder in a window (as its first folder). The open windows:" % cwd]
                + ["  " + line for line in window_lines(found)]), cwd
    return [], cwd


def handoff_check(data, me):
    """(why the hand-off cannot be made, or "", the lead it goes to)."""
    table = stewards_table(data)
    if not steward_table.stewards_of(table, me):
        return "Not done: no supervisor manages this conversation." + NOT_HANDED, ""
    lead = steward_table.lead_of(table, me)
    if not lead:
        return "Not done: the supervisors of this conversation only observe it now." + NOT_HANDED, ""
    if not any(shows(w, lead) for w in windows(data)):
        return "Not done: its lead supervisor is not open in a VS Code window." + NOT_HANDED, lead
    return "", lead


def take_lead_check(table, me, key, asking):
    """Why --take-lead cannot go ahead with the table as it is now, as (line, exit code); None when the window decides."""
    t = title(table, key)
    if steward_table.lead_of(table, key) == me:
        return 'You already lead "%s"; act on it as the user asked.' % t, 0
    if asking or getattr(table, "version", 0) < 4:
        return None
    again = " Ask the user again with --take-lead %s --ask." % key
    pending = (steward_table.lead_entry(table, key) or {}).get("pending") or {}
    lead = steward_table.lead_of(table, key)
    if pending and lead:
        old = steward_table.name_of(table, lead)
        if pending.get("to") == me:
            return '"%s" is being handed over from %s to you; send it nothing until a notice says you lead it.' % (t, old), 0
        return 'Not done: "%s" is being handed over from %s to %s.' % (t, old, steward_table.name_of(table, pending.get("to"))), 1
    ticket = getattr(table, "tickets", {}).get(me + " " + key)
    if not ticket:
        return 'Not done: you have not asked the user whether to take over "%s".%s' % (t, again), 1
    if time.time() * 1000 - ticket["at"] >= steward_table.TICKET_SECONDS * 1000:
        return 'Not done: you asked the user about taking over "%s" more than 30 minutes ago.%s' % (t, again), 1
    if ticket["term"] != steward_table.term_of(table, key):
        return 'Not done: the lead of "%s" changed after you asked the user.%s' % (t, again), 1
    return None


def hand_over_check(table, me, key):
    """The window's reason for refusing a hand-over of `key` from `me`, when the table shows another steward is the
    lead handing it over, or ""."""
    e = steward_table.lead_entry(table, key) or {}
    lead = steward_table.lead_of(table, key)
    if not e.get("pending") or not lead or lead == me:
        return ""
    return "Only %s, the lead handing \"%s\" over, can run --hand-over." % (steward_table.name_of(table, lead), title(table, key))


def next_seq(directory, target):
    """One more than the highest sequence number among the requests for `target` still in the relay folder, taken,
    being carried out or not. Best effort: a request written at the same moment can get the same number, and the window then orders by time."""
    top = 0
    try:
        names = os.listdir(directory)
    except OSError:
        return 1
    for name in names:
        if name.endswith(RESULT_SUFFIX) or name.endswith(".tmp") or not (name.endswith(".json") or ".taken-" in name or ".doing-" in name):
            continue
        try:
            with open(os.path.join(directory, name), encoding="utf-8") as fh:
                r = json.load(fh)
        except (OSError, ValueError):
            continue
        seq = r.get("seq") if isinstance(r, dict) and r.get("to") == target else None
        if isinstance(seq, int) and not isinstance(seq, bool) and seq > top:
            top = seq
    return top + 1


def old_build(data, sid):
    """OLD_BUILD for the first window that shows `sid`, or "" when none does."""
    name = next((w.get("name") or "(untitled)" for w in windows(data) if shows(w, sid)), None)
    return OLD_BUILD % name if name is not None else ""


def taken_by(directory, rid):
    """The pid of the window that took request `rid`, read from the request's new file name, or ""."""
    try:
        names = os.listdir(directory)
    except OSError:
        return ""
    return next((n.rsplit("-", 1)[1] for n in names if n.startswith(rid + ".") and ".taken-" in n), "")


def resume_said(r, name, text):
    """What a resume's answer says, and whether it was all done."""
    outcome, reason = r.get("outcome", ""), r.get("reason") or r.get("outcome", "")
    where = 'the VS Code window "%s"' % name if name else "a VS Code window"
    ticked = (TICKED if r.get("ticked") is True else "") + LEADS
    if outcome == "submitted":
        return ("Opened: the conversation was opened in an editor tab in %s%s%s" % (where, (
            ", and the message was typed into its input and sent as the user's message." if text else "."), ticked)), True
    if r.get("opened") is True:
        if outcome == "uncertain":
            return "Opened in an editor tab in %s, but it is unclear whether the message was sent: %s.%s" % (where, reason, ticked), False
        return "Opened in an editor tab in %s, but the message was not sent: %s.%s" % (where, reason, ticked), False
    if outcome == "uncertain":
        return "Unclear whether it was opened: %s" % reason, False
    return "Not done: %s" % reason, False


def read_input():
    # Read as bytes: on Windows the console code page would otherwise decode the message, and fail on Chinese.
    raw = sys.stdin.buffer.read()
    try:
        return raw.decode("utf-8").strip()
    except UnicodeDecodeError:
        return raw.decode("utf-8", "replace").strip()


USAGE = ("usage: steward-relay.py [--rename | --close [--confirmed] | --open [--temp] | --resume]"
         " <session id or folder> [<plugin data directory>] < text\n"
         "       steward-relay.py --rename <session id or key> [--said-at <time>] [<plugin data directory>] < title\n"
         "       steward-relay.py --suggest-title <session id or key> [<plugin data directory>] < title and reason\n"
         "       steward-relay.py --handoff [<plugin data directory>] < text\n"
         "       steward-relay.py --take-lead <session id or key> [--ask] [<plugin data directory>]\n"
         "       steward-relay.py --hand-over <session id or key> [<plugin data directory>] < note\n"
         "       steward-relay.py --take | --drop <session id, key or title> [<plugin data directory>]\n"
         "       steward-relay.py --all | --new on|off [<plugin data directory>]\n"
         "       steward-relay.py --archive <session id> [<session id> ...] [<plugin data directory>]\n"
         "       steward-relay.py --transfer <session id> <session id or key> [...] [--said-at <time>] [<plugin data directory>]")


def gone(args):
    """The usage error for a flag this script no longer takes, or ""."""
    flag = next((a[2:] for a in args if a.startswith("--") and a[2:] in GONE), "")
    return "usage error: --%s is gone: %s.\n%s" % (flag, GONE[flag], USAGE) if flag else ""


def write_request(directory, request):
    """Write `request` with its id, lead term and sequence number; (request file, result file)."""
    os.makedirs(directory, exist_ok=True)
    request["seq"] = next_seq(directory, request["to"])
    request_file = os.path.join(directory, request["id"] + REQUEST_SUFFIX)
    write_atomic(request_file, json.dumps(request, ensure_ascii=False))
    return request_file, os.path.join(directory, request["id"] + RESULT_SUFFIX)


def archive(args):
    """--archive, as the paragraph about it at the top of this file says."""
    rest = [a for a in args if a != "--archive"]
    if any(a in FLAGS + MODIFIERS + VALUED for a in rest):
        print(USAGE)
        return 2
    data = rest.pop() if rest and os.path.isabs(rest[-1]) else A.FALLBACK
    names = rest or (read_input().split() if not sys.stdin.isatty() else [])
    ids = []
    for n in names:
        sid = steward_table.managed_id(n)
        if not sid or steward_table.is_other(sid):
            print("Not done: %s is not a Claude Code session id." % n)
            return 1
        if sid not in ids:
            ids.append(sid)
    if not ids:
        print("Not done: no conversation was named.")
        return 1
    if len(ids) > ARCHIVE_MAX:
        print("Not done: %d conversations were named; give at most %d at a time." % (len(ids), ARCHIVE_MAX))
        return 1
    steward = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
    if not SESSION_NAME.match(steward):
        print("Not done: CLAUDE_CODE_SESSION_ID is not set, so this was not run from the supervisor conversation.")
        return 1
    table = stewards_table(data)
    refused = [(sid, not_lead(table, steward.lower(), sid)) for sid in ids]
    for sid, why in refused:
        if why:
            t = steward_table.title_of(table, sid)
            print("Not archived: %s: %s" % ('"%s" (%s)' % (t, sid) if t else sid, why))
    ids = [sid for sid, why in refused if not why]
    if not ids:
        return 1
    directory = os.path.join(data, RELAY_DIR)
    rid = str(uuid.uuid4())
    request_file, result = write_request(directory, {
        "id": rid, "action": "archive", "to": ids[0], "ids": ids, "text": "", "steward": steward.lower(),
        "term": steward_table.term_of(table, ids[0]), "terms": {sid: steward_table.term_of(table, sid) for sid in ids},
        "at": int(time.time() * 1000)})
    deadline = time.time() + WAIT_SECONDS
    while time.time() < deadline:
        if os.path.exists(result):
            try:
                with open(result, encoding="utf-8") as fh:
                    r = json.load(fh)
            except (OSError, ValueError):
                time.sleep(0.2)
                continue
            try:
                os.remove(result)
            except OSError:
                pass
            each = [e for e in listed(r.get("results")) if isinstance(e, dict)]
            if not each:
                print("Not done: %s." % (r.get("reason") or r.get("outcome") or "no answer"))
                return 1
            for e in each:
                sid = str(e.get("sessionId") or "")
                who = '"%s" (%s)' % (e.get("title"), sid) if e.get("title") else sid
                if e.get("outcome") == "archived":
                    print("Archived: %s." % who)
                else:
                    print("Not archived: %s: %s" % (who, end(e.get("reason") or e.get("outcome") or "no reason given")))
            return 0 if all(e.get("outcome") == "archived" for e in each) and len(each) == len(refused) else 1
        time.sleep(0.25)
    try:
        os.remove(request_file)
        print("Not done: no VS Code window showing this supervisor conversation took the request."
              + old_build(data, steward.lower()))
    except OSError:
        print("Unclear whether it was done: a window took the request but gave no answer in time.")
    return 1


def said_at(text):
    """Parses a time as steward-peek.py --said prints it ("2026-01-15 09:30:00 UTC"), or an ISO time read as UTC when it
    has no zone, into milliseconds since the epoch; None when it does not parse."""
    t = str(text or "").strip()
    seconds = epoch(t[:-4] if t.endswith(" UTC") else t)
    return None if seconds is None else int(seconds * 1000)


def transfer(args):
    """--transfer, as the paragraph about it at the top of this file says."""
    rest, at, i = [], 0, 0
    while i < len(args):
        a = args[i]
        if a == "--said-at":
            if i + 1 >= len(args) or at:
                print(USAGE)
                return 2
            at = said_at(args[i + 1])
            if at is None:
                print('Not done: --said-at takes a time as steward-peek.py --said prints it, such as "2026-01-15 09:30:00 UTC".')
                return 2
            i += 2
            continue
        if a != "--transfer":
            rest.append(a)
        i += 1
    if any(a in FLAGS + MODIFIERS + VALUED for a in rest) or not rest:
        print(USAGE)
        return 2
    data = rest.pop() if len(rest) > 1 and os.path.isabs(rest[-1]) else A.FALLBACK
    target = steward_table.managed_id(rest[0])
    if not target or steward_table.is_other(target):
        print("Not done: %s is not a Claude Code session id; only a Claude Code conversation can be a supervisor." % rest[0])
        return 1
    names = rest[1:] or (read_input().split() if not sys.stdin.isatty() else [])
    steward = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
    if not SESSION_NAME.match(steward):
        print("Not done: CLAUDE_CODE_SESSION_ID is not set, so this was not run from the supervisor conversation.")
        return 1
    me = steward.lower()
    if target == me:
        print("Not done: the target is this supervisor itself.")
        return 1
    keys = []
    for n in names:
        key = steward_table.managed_id(n)
        if not key:
            print("Not done: %s is neither a Claude Code session id nor a key." % n)
            return 1
        if key not in keys:
            keys.append(key)
    if not keys:
        print("Not done: no conversation was named.")
        return 1
    if len(keys) > TRANSFER_MAX:
        print("Not done: %d conversations were named; give at most %d at a time." % (len(keys), TRANSFER_MAX))
        return 1
    table = stewards_table(data)
    refused = []
    for key in keys:
        lead = steward_table.lead_of(table, key)
        why = "it is the target" if key == target else "it is a supervisor" if key in table \
            else "it is not on your list" if not steward_table.manages(table, me, key) \
            else "it is led by %s; you observe it" % steward_table.name_of(table, lead) if lead and lead != me else ""
        refused.append((key, why))
    for key, why in refused:
        if why:
            t = steward_table.title_of(table, key)
            print("Not moved: %s: %s." % ('"%s" (%s)' % (t, key) if t else key, why))
    keys = [key for key, why in refused if not why]
    if not keys:
        return 1
    directory = os.path.join(data, RELAY_DIR)
    request_file, result = write_request(directory, {
        "id": str(uuid.uuid4()), "action": "transfer", "to": target, "ids": keys, "text": "", "steward": me,
        "saidAt": at, "terms": {key: steward_table.term_of(table, key) for key in keys}, "at": int(time.time() * 1000)})
    deadline = time.time() + WAIT_SECONDS
    while time.time() < deadline:
        if os.path.exists(result):
            try:
                with open(result, encoding="utf-8") as fh:
                    r = json.load(fh)
            except (OSError, ValueError):
                time.sleep(0.2)
                continue
            try:
                os.remove(result)
            except OSError:
                pass
            said = r.get("said") if isinstance(r.get("said"), dict) else {}
            if said.get("text"):
                print('The user\'s message that asked for it: %s UTC, "%s"' % (
                    time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime((said.get("at") or 0) / 1000)), said["text"]))
            each = [e for e in listed(r.get("results")) if isinstance(e, dict)]
            if not each:
                print("Not done: %s" % end(r.get("reason") or r.get("outcome") or "no answer"))
                return 1
            for e in each:
                key = str(e.get("key") or "")
                who = '"%s" (%s)' % (e.get("title"), key) if e.get("title") else key
                if e.get("outcome") == "moved":
                    print("Moved: %s." % who)
                else:
                    print("Not moved: %s: %s" % (who, end(e.get("reason") or e.get("outcome") or "no reason given")))
            if isinstance(r.get("targetLine"), str) and r["targetLine"]:
                print(r["targetLine"])
            return 0 if all(e.get("outcome") == "moved" for e in each) and len(each) == len(refused) else 1
        time.sleep(0.25)
    try:
        os.remove(request_file)
        print("Not done: no VS Code window showing this supervisor conversation took the request." + old_build(data, me))
    except OSError:
        print("Unclear whether it was done: a window took the request but gave no answer in time.")
    return 1


def end(reason):
    """`reason` as the end of a sentence: the window's reasons end with their own full stop, older ones do not."""
    reason = str(reason).rstrip()
    return reason if reason.endswith((".", "?", "!")) else reason + "."


def take_lead_said(r, table, key):
    outcome, t = r.get("outcome", ""), title(table, key)
    if outcome == "ask" and isinstance(r.get("question"), str) and r["question"].strip():
        return ("Ask the user this, word for word, and end your turn without acting on the conversation:\n\n%s\n\n"
                "Only a clear yes in the user's next message counts. Then run steward-relay.py --take-lead %s, without "
                "--ask. Otherwise take nothing over, and say so in one line." % (r["question"].strip(), key)), True
    if outcome == "pending":
        lead = str(r.get("lead") or "").lower()
        who = '"%s" (%s)' % (r.get("leadTitle"), lead) if r.get("leadTitle") else steward_table.name_of(table, lead) if lead else "its lead"
        return ('Agreed: %s is asked to hand "%s" over to you, and leads it until then, at most 10 minutes. A notice tells '
                "you when you lead it; send it nothing before that." % (who, t)), True
    if outcome == "lead":
        return ('You lead "%s" now. A notice asks you to tell the conversation so; do that before you go on with what '
                "the user asked." % t), True
    return "Not done: %s" % end(r.get("reason") or outcome or "no answer"), False


def hand_over_said(r, table, key):
    outcome, t = r.get("outcome", ""), title(table, key)
    to = str(r.get("lead") or ((steward_table.lead_entry(table, key) or {}).get("pending") or {}).get("to") or "").lower()
    who = '"%s" (%s)' % (r.get("leadTitle"), to) if r.get("leadTitle") else steward_table.name_of(table, to) if to else "the other supervisor"
    if outcome == "submitted":
        return 'Handed over: the note was sent to "%s", and %s leads it now; you observe it.' % (t, who), True
    if outcome == "kept":
        return ('Handed over: "%s" is not open in a VS Code window, so it is shown the note at its next turn; %s leads it '
                "now and you observe it." % (t, who)), True
    if outcome == "uncertain":
        return "Unclear whether it was handed over: %s" % end(r.get("reason") or outcome), False
    return "Not done: %s" % end(r.get("reason") or outcome or "no answer"), False


def plan_of(data, table, key):
    """The plan file of conversation `key`, beside which its title records are kept: in `data` for a Claude Code
    conversation, where the table recorded it for another agent's, or "" when it recorded none."""
    if steward_table.is_other(key):
        return next((t["paths"][key] for t in table.values() if t["paths"].get(key)), "")
    return os.path.join(data, key + ".json")


def title_refusal(plan, key, text, asked):
    """The line that refuses `text` as the new title of `key`, or "" when check_title passes it."""
    if plan:
        fault = check_title(os.path.basename(plan)[:-len(".json")], text, os.path.dirname(plan), asked)
    else:
        fault = title_fault(text, asked)
    if not fault:
        return ""
    rule = title_rule(read_title(plan)) if plan and not asked else None
    return "Not done: %s.%s" % (fault, SUGGEST_FIRST % (key, key) if rule and rule[0] == "user" else "")


def minutes(n):
    return "under a minute" if n < 1 else "1 minute" if n == 1 else "%d minutes" % n


def soon_note(mine):
    """SOON for this steward's titling record `mine`, or "" when its last rename or suggestion is 30 minutes old or more."""
    n = recent_titling(mine)
    return SOON % minutes(n) if n is not None else ""


def suggest_title(args):
    """--suggest-title, as the paragraph about it at the top of this file says."""
    rest = [a for a in args if a != "--suggest-title"]
    if any(a in FLAGS + MODIFIERS + VALUED or a == "--said-at" for a in rest) or not 1 <= len(rest) <= 2 \
            or (len(rest) == 2 and not os.path.isabs(rest[1])):
        print(USAGE)
        return 2
    key = steward_table.managed_id(rest[0])
    data = rest[1] if len(rest) == 2 else A.FALLBACK
    if not key:
        print("Not done: %s is neither a Claude Code session id nor a key." % rest[0])
        return 1
    if steward_table.is_other(key) and not steward_table.allowed(key):
        print("Not done: a supervisor cannot act on conversations of %s." % steward_table.label_of(key))
        return 1
    steward = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
    if not SESSION_NAME.match(steward):
        print("Not done: CLAUDE_CODE_SESSION_ID is not set, so this was not run from the supervisor conversation.")
        return 1
    me = steward.lower()
    table = stewards_table(data)
    if not steward_table.manages(table, me, key):
        print('Not done: %s is not on your list.' % ('"%s" (%s)' % (title(table, key), key) if title(table, key) != key else key))
        return 1
    refused = not_lead(table, me, key)
    if refused:
        print("Not done: " + refused)
        return 1
    lines = read_input().splitlines() if not sys.stdin.isatty() else []
    new = lines[0].strip() if lines else ""
    why = "\n".join(lines[1:]).strip()
    if not new:
        print("Not done: nothing on standard input.")
        return 1
    if not why:
        print("Not done: give the reason on the lines after the title.")
        return 1
    fault = title_fault(new)
    if fault:
        print("Not done: %s." % fault)
        return 1
    plan = plan_of(data, table, key)
    was = ((read_title(plan) or {}).get("title") if plan else "") or steward_table.title_of(table, key)
    new = " ".join(new.split())
    if " ".join(was.split()) == new:
        print('Not noted: "%s" is the title already.' % new)
        return 1
    mine = os.path.join(data, me + ".json")
    soon = soon_note(mine)
    try:
        earlier = note_suggestion(mine, key, was, new, why)
    except OSError as e:
        print("Not done: your titling record could not be written (%s)." % e)
        return 1
    if earlier:
        print('Not noted: "%s" was suggested here already, at %s; do not suggest it again.'
              % (new, utc_minute(earlier["at"]) if earlier["at"] else "an unrecorded time"))
        return 1
    if soon:
        print(soon)
    print(SUGGESTED % (new, '"%s"' % was if was else key, key))
    return 0


def main(argv):
    args = argv[1:]
    said = gone(args)
    if said:
        print(said)
        return 2
    if "--archive" in args:
        return archive(args)
    if "--transfer" in args:
        return transfer(args)
    if "--suggest-title" in args:
        return suggest_title(args)
    said_at_ms = 0
    if "--said-at" in args:
        i = args.index("--said-at")
        if "--rename" not in args or i + 1 >= len(args) or args.count("--said-at") > 1:
            print(USAGE)
            return 2
        said_at_ms = said_at(args[i + 1])
        if said_at_ms is None:
            print('Not done: --said-at takes a time as steward-peek.py --said prints it, such as "2026-01-15 09:30:00 UTC".')
            return 2
        args = args[:i] + args[i + 2:]
    asked = bool(said_at_ms)
    action = next((a for a in args if a in FLAGS), "")
    confirmed = "--confirmed" in args
    listing = "--windows" in args
    asking = "--ask" in args
    temporary = "--temp" in args
    valued, rest, i, bad = {}, [], 0, False
    while i < len(args):
        a = args[i]
        if a in VALUED:
            if i + 1 >= len(args) or a in valued:
                bad = True
            else:
                valued[a] = args[i + 1]
            i += 2
            continue
        if a not in FLAGS + MODIFIERS:
            rest.append(a)
        i += 1
    if listing:
        for line in window_lines(windows(rest[0] if rest else A.FALLBACK)):
            print(line)
        return 0
    handing = action == "--handoff"
    switching = action in SWITCHES
    naming = action in ("--take", "--drop")
    taking = action == "--take-lead"
    giving = action == "--hand-over"
    drafting = action == "--draft"
    row = rest.pop(1) if drafting and len(rest) > 1 else ""
    named = " ".join(read_input().split()) if naming and not sys.stdin.isatty() else ""
    # With --handoff, --all, --new, or a conversation named in a here-document, the first argument, if any, is the
    # plugin data directory.
    if handing or switching or named:
        rest = [""] + rest
    target = named or (rest[0] if rest else "")
    opening = action == "--open"
    if bad or (opening and not os.path.isabs(target)) \
            or (not opening and not handing and not switching and not naming and not steward_table.managed_id(target)) \
            or (confirmed and action != "--close") or (asking and not taking) or (temporary and not opening) \
            or len([a for a in args if a in FLAGS]) > 1 \
            or len(rest) > 2 or (switching and valued.get(action) not in ("on", "off")) or (drafting and not ROW.match(row)):
        print(USAGE)
        return 2
    other = not opening and not handing and not switching and not naming and steward_table.is_other(steward_table.managed_id(target))
    if other and not steward_table.allowed(target):
        print("Not done: a supervisor cannot send to conversations of %s." % steward_table.label_of(target))
        return 1
    renaming = action == "--rename"
    if other and action and not taking and not giving and not drafting and not renaming:
        print(NO_ACTIONS % {"label": steward_table.label_of(target)})
        return 1
    steward = os.environ.get("CLAUDE_CODE_SESSION_ID", "")
    if not SESSION_NAME.match(steward):
        print("Not done: CLAUDE_CODE_SESSION_ID is not set, so this was not run from a Claude Code conversation."
              if action == "--handoff" else
              "Not done: CLAUDE_CODE_SESSION_ID is not set, so this was not run from the supervisor conversation.")
        return 1
    me = steward.lower()
    resuming = action == "--resume"
    text = ""
    # A resume's message is optional, and a terminal would wait for one.
    if action not in ("--close", "--take-lead") + LIST and not (resuming and sys.stdin.isatty()):
        text = read_input()
    if not text and action not in ("--close", "--resume", "--take-lead") + LIST:
        print("Not done: nothing on standard input.")
        return 1
    if naming and not target:
        print("Not done: no conversation was named.")
        return 1
    data = rest[1] if len(rest) > 1 else A.FALLBACK
    target = target if opening or naming else valued[action] if switching else "" if handing \
        else steward_table.managed_id(target)
    table = stewards_table(data)
    # Only the actions on a conversation are refused for an observer; a list change is the steward's own.
    acting = not opening and not handing and not naming and not switching
    cwd = ""
    if acting and not taking and not giving:
        refused = not_lead(table, me, target)
        if refused:
            print("%s: %s" % ("Not sent" if not action else "Not done", refused))
            return 1
    mine = os.path.join(data, me + ".json")
    if renaming:
        refused = title_refusal(plan_of(data, table, target), target, text, asked)
        if refused:
            print(refused)
            return 1
        soon = "" if asked else soon_note(mine)
        if soon:
            print(soon)
    if taking:
        said = take_lead_check(table, me, target, asking)
        if said:
            print(said[0])
            return said[1]
    if giving:
        refused = hand_over_check(table, me, target)
        if refused:
            print("Not done: " + refused)
            return 1
    if resuming:
        said, cwd = resume_check(data, target)
        if said:
            print("\n".join(said))
            return 1
    elif handing:
        said, target = handoff_check(data, me)
        if said:
            print(said)
            return 1
    rid = str(uuid.uuid4())
    request = {"id": rid, "action": action[2:] if action else "send", "to": target, "text": text,
               "at": int(time.time() * 1000)}
    request["from" if action == "--handoff" else "steward"] = me
    if acting or handing:
        request["term"] = steward_table.term_of(table, me if handing else target)
    if taking:
        request["ask"] = asking
    if renaming and asked:
        request["asked"] = True
        request["saidAt"] = said_at_ms
    if renaming and other:
        request["source"] = steward_table.parse(target)[0]
    if drafting:
        request["row"] = row
    if confirmed:
        request["confirmed"] = True
    if temporary:
        request["temp"] = True
    directory = os.path.join(data, RELAY_DIR)
    request_file, result = write_request(directory, request)
    # An open also waits for the new tab to send its first message, and a resume for the panel to show the conversation.
    deadline = time.time() + (RESUME_WAIT_SECONDS if resuming else OPEN_WAIT_SECONDS if opening
                              else OTHER_WAIT_SECONDS if other and not taking else WAIT_SECONDS)
    while time.time() < deadline:
        if os.path.exists(result):
            try:
                with open(result, encoding="utf-8") as fh:
                    r = json.load(fh)
            except (OSError, ValueError):
                time.sleep(0.2)
                continue
            try:
                os.remove(result)
            except OSError:
                pass
            outcome = r.get("outcome", "")
            reason = r.get("reason") or ""
            if resuming:
                name = next((w.get("name") or "(untitled)" for w in windows(data) if w.get("pid") == r.get("window")), "")
                line, done = resume_said(r, name, text)
                print(line)
                return 0 if done else 1
            if taking or giving:
                line, done = (take_lead_said if taking else hand_over_said)(r, table, target)
                print(line)
                return 0 if done else 1
            if handing:
                sid = r.get("steward") or target
                if outcome == "submitted":
                    print(HANDED % ('"%s" (%s)' % (r.get("stewardTitle"), sid) if r.get("stewardTitle") else sid or "(unknown)"))
                    return 0
                print("Not done: %s%s" % (end(reason or outcome), NOT_HANDED))
                return 1
            if drafting:
                if outcome == "drafted":
                    print(DRAFTED_HERE)
                    return 0
                said = DRAFT_NOT.get(outcome, "Not drafted: %s.")
                print(said % end(reason or outcome).rstrip(".") if "%s" in said else said)
                return 1
            if action in LIST:
                print("%s: %s" % ("Done" if outcome == "submitted" else "Not done", end(reason or outcome)))
                return 0 if outcome == "submitted" else 1
            if renaming:
                said = r.get("said") if isinstance(r.get("said"), dict) else {}
                if said.get("text"):
                    print('The user\'s message that asked for it: %s UTC, "%s"' % (
                        time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime((said.get("at") or 0) / 1000)), said["text"]))
                if outcome == "submitted" and not asked:
                    try:
                        note_renamed(mine, target)
                    except OSError as e:
                        print("Your titling record could not be written (%s)." % e)
            if outcome == "submitted":
                made = "" if not temporary else TEMPORARY if r.get("temporary") is True \
                    else NOT_TEMPORARY % (r.get("temporaryReason") or "the window did not say why")
                print(DONE.get(action, SENT_OTHER if other else SAID["submitted"]) + (TICKED if r.get("ticked") is True else "")
                      + (LEADS if opening else "") + made)
                dropped = [d for d in r.get("dropped") or [] if isinstance(d, str)]
                if dropped:
                    print(DROPPED % ", ".join('"%s"' % d for d in dropped))
                if opening:
                    sid = r.get("sessionId") or ""
                    print("Session id: %s" % sid if sid else "Its session id was not known yet; it is in the Supervisor panel.")
                return 0
            if outcome == "drafted" and not action:
                print(DRAFTED)
                return 1
            if outcome == "queued" and not action:
                print("%s: %s" % (SAID["queued"], end(reason or outcome)))
                return 0
            line = SAID.get(outcome, "Not sent") if not action else ("Not done" if outcome != "uncertain" else SAID["uncertain"])
            print("%s: %s" % (line, reason or outcome))
            return 1
        time.sleep(0.25)
    try:
        os.remove(request_file)
        if opening:
            print("Not done: no VS Code window whose first folder is that folder took the request. Run --windows to see the "
                  "open ones.")
        elif resuming:
            print("Not done: no VS Code window whose first folder is its folder, %s, took the request. The open windows:" % cwd)
            for line in window_lines(windows(data)):
                print("  " + line)
        elif handing:
            print("Not done: no VS Code window showing its lead supervisor took the request." + old_build(data, target)
                  + NOT_HANDED)
        elif action in LIST or other or taking or giving or drafting:
            print("Not done: no VS Code window showing this supervisor conversation took the request." + old_build(data, me))
        else:
            older = old_build(data, target)
            print("Not done: no VS Code window that shows that conversation took the request."
                  + (older or " If no window has it open, --resume opens it."))
    except OSError:
        if resuming:
            taker = taken_by(directory, rid)
            name = next((w.get("name") or "(untitled)" for w in windows(data) if str(w.get("pid")) == taker), "")
            print('Still opening: %s took the request and is opening the conversation; a long one can take a few minutes '
                  "to load, and %s. Check later with --windows that a window shows it."
                  % ('the VS Code window "%s"' % name if name else "a VS Code window",
                     "the message is typed into it once it has" if text else "nothing more is needed"))
        else:
            print("Unclear whether it was done: a window took the request but gave no answer in time.")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
