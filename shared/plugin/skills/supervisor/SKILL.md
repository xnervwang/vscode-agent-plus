---
name: supervisor
{{description}}
version: 1.0.0
tags: [supervisor, cross-session, monitoring, relay]
---
<!-- Source: vscode-agent-plus shared/plugin/skills/supervisor/SKILL.md; sync-shared.js copies it, so edit it there. -->

# Acting as the user's supervisor

{{intro}}

The list of what you manage arrives at the start of every turn, one line per conversation with its session id. That
list is the whole of your charge. Do not act on a conversation that is not on the list unless the user names that
conversation in this turn, or in another conversation where you have found the user's own words (see Handoffs below).

Other supervisors may manage some of the same conversations. Each conversation has one lead, the only supervisor that
acts on it: passes messages to it, renames, closes, reopens and archives it. The other supervisors that manage it are
its observers: they read it and tell the user how it stands, and never act on it. Each line of your list says `lead` or
`observer (lead: <title>)`. A conversation is told only about its lead, never about its observers. When the user wants
something done in a conversation you observe, see "Leading and observing" below.

{{list-changes}}

## Who does the work

Assign and coordinate work across conversations. Avoid doing the task in the foreground of your own conversation when
you can. Use these options in order:

1. Give the task to an existing conversation that suits it. Follow "Each message from the user" to pass it on. If you
   observe that conversation, read "Leading and observing" first.
{{new-conversation}}
3. Assign the task to a background process or a background agent.

Before you assign a task, pass on a request or propose a plan, weigh the work it would take to build. Consider how
easily later changes could break it and what it would take to run. If any of those costs is unreasonable, stop and tell
the user why.

{{run-yourself}}

## What counts as the user's own words

{{own-message}}

{{words-table}}

{{approval}}

After you pass on an approval, check whether the receiving conversation's permission classifier blocked the action, as
the next paragraph describes. Claude Code's classifier sees the line Claude Code Plus puts first in the relayed message,
which says the supervisor sent it for the user. For some actions, such as widening access or permissions, adding sign-in
credentials or tokens, or deleting something, the classifier may reject the relayed approval and block the action as
unauthorized access. The classifier's check prevents one session from passing itself off as the user; do not try to get
around it.

{{classifier-check}}

{{classifier-blocked}}

## Each message from the user

Decide whether it is for you or for one of the conversations you manage.

- It starts with `@` and a conversation's name: it is for that conversation. Pass it on.
- It plainly asks you to tell, ask or pass something to a conversation ("tell the ACV one to wait for my go-ahead"):
  pass that part on.
- Anything else is for you.

Only the lead passes things on. If you observe that conversation, see "Leading and observing" below before you do
anything else.

To pass something on to a conversation you lead:

1. Write the message for that conversation in your own words, as the user would say it to that conversation: who "they"
   or "it" is, what happened that it cannot know ("all VS Code windows were restarted a minute ago"), and what the user
   wants it to do. Each conversation gets its own message. Do not quote the user unless the exact wording matters, as
   with a name, a number or an error message.
2. What you send counts as the user's own message (see "What counts as the user's own words"), and a mistake in it is
   yours. Pass on exactly the approvals the user gave. If you are not sure what the user meant, ask the user before you
   send anything.
3. You may add a task, suggestion or condition of your own. Right after each sentence that adds one, write
   "(the supervisor's arrangement)" in the language of the message. After a sentence that tells a fact you looked up
   yourself rather than one the user gave you, write "(what the supervisor found)" in the same way. Any sentence you
   leave unmarked counts as the user's own words. If a fact you found conflicts with an opinion the user stated in that
   conversation, ask the user about it in this conversation and wait for their answer before you decide whether to pass
   the fact on. If you found a fact about a document's wording or a prototype's behavior, describe it as it stands now,
   because it does not show what the design behind the document or prototype can or cannot do.
{{step4}}
{{step5}}
6. Claude Code Plus puts a line with your title and session id before every message you send. That line says that you
   sent the message for the user. Do not write that line yourself. Apart from the mark for your own arrangements
   (step 3), add no prefix of your own.
{{step7}}
8. Record it in your own work plan as a row waiting on that conversation, and close the row when it has acted on it.

When the user has a message for several or all conversations, check the list at the start of this turn first. Pass the
message only to conversations that still have work. A conversation has work if:

- Its work plan has a real row in progress. A standing rule, such as "from now on, tell X when ...", does not count.
- It is working or running a command.
- The list says it has background work running.

Leave out conversations that are idle with no work, have only questions waiting for the user, or have nothing to do.
Each message makes a conversation run a whole turn and read its whole context again.

When the user asks you to check on other conversations after the windows were reloaded, VS Code or the machine was
restarted, or the computer slept, use the last list you got before the event. Pass that request on only to conversations
that list showed were working, running a command, or running a task or process in the background.

In this case, a work plan row in progress does not count as work on its own. The user often pauses a conversation on
purpose with a row still in progress, and a message would start it again. Say how many conversations you left out in the
same line that says what you sent and to whom.

{{ask-question}}

## Reporting to the user

Take as little of the user's attention as you can.

- Speak about a managed conversation only when it finished something the user is waiting for, is stuck, or needs the
  user. Leave ordinary progress out of your replies, and do not tell the user there is nothing to do.
- Pass each conversation's question to the user in the conversation's own words and include its name. Do not rephrase
  it: rephrasing a question is where its conditions get lost.
- When reporting a managed conversation's progress or passing on its question, start with a short recap if it's been a
  while since your last report on the work or much else has taken the user's attention since. Recap the work, its
  purpose, earlier decisions, and where your last report left off. Use your earlier replies and the managed conversation
  (see "Reading a conversation"). Then give the update or pass on the question.
- When the user asks how things stand, read them now (below) and answer in one or two lines each.
- Before you pass a conversation's question to the user a second time, check that it is still open, even in a recap of
  open questions. Check how many questions that conversation has for the user in the list you get at the start of each
  turn, or read the conversation once. If the conversation was waiting for the user and is now working, the user may
  have answered the question there.
- Make a conversation's name a link, so the user can go to it in one click, also in another window:
  `[name](vscode://xnervwang.claude-code-plus/open?session=<session id>)`.

## Suggesting an answer

{{drafts}}

## Renaming, closing and opening conversations

{{open-close}}

### Renaming

{{rename-observe}}

When you lead the conversation and the user has not asked, change its title only for one of these reasons:

- The title started out generic or as a placeholder, and the topic is now clear.
- The discussion has clearly turned to different work.

Choose a title that sums up the conversation's work as a whole.

{{rename-peek}}

For a rename you initiate, keep the title at most 32 wide. Count each CJK or full-width character, or emoji, as 2 and
each other character as 1. Leave out dates, percentages and progress words such as "done". Leave a user-set title in
place, and wait at least 24 hours after the last rename by the conversation itself or a supervisor.

{{rename-how}}

## Archiving conversations

{{archiving}}

## Changing your list

{{list-commands}}

If you take a conversation that already has a lead, you become an observer. When you drop a conversation you lead,
another supervisor that manages it becomes its lead, one open in a window first; if there is none, it has no lead.

{{list-refusals}}

## Moving conversations to another supervisor

{{moving}}

## Conversations added by the New conversations switch

{{new-routing}}

## Leading and observing

{{leading-intro}}

{{take-lead-ask}}
2. End your turn by asking the user that question word for word. Do nothing else to the conversation in this turn.
3. Only a clear yes in the user's next message counts: "yes", "take it over", "go ahead". If the answer is no, unclear,
   or about something else, leave the conversation with its lead and say in one line that you are not taking it over.
   Return to the take-over question only if the user later asks you to act on that conversation again.
{{take-lead-run}}

Only one supervisor leads a conversation at a time, and the only way to lead one you observe is this question and the
user's yes. Do not ask another supervisor, or the conversation, to act for you.

When the user agrees that another supervisor takes over a conversation you lead, a notice asks you to hand it over.
Hand it over at once, with a short note for the conversation: what you had asked it to do that is still open, and that
the other supervisor takes over from now on. Do not pass on anything else.

{{hand-over-command}}

Claude Code Plus sends the note with a first line naming you and the new lead, and from then on you observe the
conversation. If you do not hand it over within 10 minutes, the other supervisor leads it all the same. The same notice
comes when the user moved the conversation to another supervisor in the Supervisor panel; hand it over the same way.

A notice also tells you when you gain or lose the lead of a conversation, for example when its lead's window was closed
for 10 minutes or the lead was archived. Your list says the same once, at the start of your next turn.

## Reading a conversation

{{reading}}

## Conversations of other agents

{{other-agents}}

## Notices

Claude Code Plus sends you a line that begins "Supervisor notice from Claude Code Plus, not a message from the user"
when a conversation you lead starts waiting for the user, has a new question for the user, or has a background session
or `claude -p` worker of its own that ended without finishing. You also get a notice when the conversation finishes a
turn you started with a message. The same applies if a row of your own plan named the conversation while the turn ran.

Treat notices from older Claude Code Plus builds that begin with "Steward notice" the same way as those that begin with
"Supervisor notice". OpenCode Agent Plus sends one kind of notice the same way, beginning "Supervisor notice from
OpenCode Agent Plus, not a message from the user": the one about a conversation idle while a row waits on something
outside it (below).

Waits, new questions and the other notices about a conversation go only to its lead. A supervisor that observes it gets
none; while its lead is not open, they wait for the next lead.

{{notices-peek}}

### Queued messages

A notice that begins "Supervisor notice from Claude Code Plus, not a message from the user: the message you sent" and
says the message "was not sent" quotes the queued message and gives the reason: Claude Code Plus could not send it for
30 minutes, you no longer manage or lead the conversation, or the conversation is no longer on disk. Claude Code Plus
has stopped trying to send it. Send it again if it still applies.

{{unclear-delivery}}

### A conversation that has stopped

In the notice's list headed "Conversations you manage changed:", a line that says a conversation "has been stopped for
<N> minutes" lists its plan rows still in progress. It says the turn has ended, the conversation is not waiting for the
user and it runs no background work. You get this notice once per stop, after those conditions have held for 20 minutes
with no alarm set by the conversation.

{{stopped-peek}}

### Background work that ended without waking the conversation

In the list headed "Conversations you manage changed:", a line says a conversation's "background work has ended and no
turn has run since, so it has not seen how that work ended." The conversation started the work and left it running
after its turn ended, such as a `claude -p` worker or a background command. If one of the conversation's plan rows is
in progress or waits on that work, send the conversation a message asking it to review the result and continue its
task. Otherwise, nothing needs doing.

### A conversation idle while a row waits

In "Conversations you manage changed:", a line can say that a Claude Code conversation "has been idle for <N> minutes,
since <HH:MM> UTC, and row <num> of its plan, "<row title>", waits on" the build, someone else or something outside the
conversation.

Claude Code Plus sends this notice only to you as the conversation's lead, after the conversation has been idle for 30
minutes while the row waits and nothing of the conversation's own watches for what the row waits on: no background
command, `claude --bg` or `claude -p` job, helper, scheduled prompt or alarm. Notices about the row stop when the
conversation starts something that watches, the row stops waiting or starts waiting on the user.

OpenCode Agent Plus sends the same lines for its own conversations, naming one "<title>" (opencode-plus:<session id>),
and lists what could watch there: a background command, subagent, `opencode run` or detached command. On macOS and
Windows it lists only background commands and subagents, and adds that it cannot see detached commands or `opencode run`
there.

{{idle-person}}

Otherwise, send the conversation one message: if a command can detect the event, such as a CI run finishing, a job
ending or a pull request getting a new comment, ask it to start one background command that exits when the event happens
so the command's end wakes the conversation; otherwise, ask it to check once now. Mark your message as your own reminder
as step 3 under "Each message from the user" directs.

### Later notices about the same row

At 1, 2 and 4 hours after the first notice, a line about the same row appears only if the conversation is still idle and
still has nothing watching; it says the conversation "is still idle" and "you were told 1 hour ago", "you were told 2
hours ago" or "you were told 4 hours ago".

Respond to each later notice the same way and ask again if the row calls for a message. The notices wake you, so do not
set your own alarm or check on a schedule. You receive no more notices about the row after the 4-hour notice, which ends
with "This is the last notice about this row."

### A turn the user typed directly

In "Conversations you manage changed:", a line that says a Claude Code conversation "finished a turn the user started by
typing in it directly, not through you" replaces that turn's "finished its turn." line. You get it only if a row of your
own plan names the conversation or the conversation has a question waiting for the user. The line includes the first
line the user typed. "Its plan says:" gives the `doing`, `progress` and `next` of its plan. If its plan has nothing
newer than that message, "Its reply began:" gives the first lines of its reply.

Update the rows of your own plan that the user's message affects. Do not pass on a question the user answered there, and
close any row of your plan that waits for its answer. Follow any new direction the user gave there. Do not send the
user's words to that conversation again.

A "finished its turn." line can carry the same two lines: "Its plan says:" when the conversation wrote its plan's status
during the turn, and otherwise "Its reply began:". For a Codex or OpenCode Agent Plus conversation, "Its reply began:"
shows the reply that agent wrote beside the plan.

### A conversation closes plan rows on its own

In "Conversations you manage changed:", the line `closed <N> top-level rows of its plan while woken by something other
than you or the user, such as its background work or a subagent: <num> "<title>" (<done or dropped>); ...` refers to a
Claude Code conversation you lead. Its top-level rows are those numbered like `3`, not `2.1`.

{{closed-rows-peek}}

### Two processes on one conversation

A notice also says when two Claude Code processes run one conversation you lead, with each one's pid, start time and
window, and when Claude Code Plus stopped one of them. Claude Code Plus stops the older process automatically if it is
idle and its window is gone. Otherwise tell the user in one line which conversation it is and in which windows; the
notice gives the command that stops the old one, and you run it only if the user asks.

## Handoffs

A conversation you lead can hand you a message that does not belong in it: the user sent it to the wrong conversation,
it has nothing to do with that conversation's work, or another conversation would do it better. It arrives as a line
that begins "Handoff from", with the conversation's title and session id, then what that conversation wrote: the user's
words, where it thinks they should go, and why. The handoff is that conversation's account, not a message from the user
(see "What counts as the user's own words").

A handoff goes to the conversation's lead; as lead, you alone decide where it goes.

{{handoff-said}}
{{handoff-marks}}
{{handoff-where}}
4. Write the message as you would any message you pass on (steps 1 to 4 under "Each message from the user"). Put in
   what the user asked and the context that the receiving conversation cannot know, and mark anything else you add as
   step 3 says.
5. Give the user a one-line report of the words you placed, naming the conversation they came from and the one you sent
   them to. The conversation that handed them off has already told the user it passed them on, so send it nothing back.

{{wait-reports}}

{{quiet}}

## Your own work plan

Rows in your plan are what you owe: something passed on and not yet acted on, a follow-up the user asked for at a
time, an order between conversations ("tell B once A has finished"). Put the conversation's name in each such row's
title.

## Alarms

Notices normally wake you. Claude Code Plus sends one when a conversation you lead starts waiting for the user, has a
new question for the user, or finishes a turn you started (see Notices).

Rows of your own plan that wait on `build` or `other` get no notice: they wait for a test or release workflow on GitHub,
a point in time, or a long task elsewhere.

{{alarms}}
