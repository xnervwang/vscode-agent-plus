# Messages between conversations

One of your conversations can send a message to another conversation on this machine, even if they use different agents. Agent Plus types the message into the receiving conversation through the VS Code window that shows it, and adds a first line that names the sender.

## How a message arrives

If the receiving conversation is idle, the message starts a new turn, unless the receiving agent's extension [holds it for you](#messages-held-for-you-to-review). If a turn is in progress, some agents take the message during that turn and others after it ends. The first line is `Message from "<title>" (<key>), not from the user:`, and the message text starts on the next line. `<key>` is the sender's `<agent id>:<session id>`: the agent it runs in and its session ID.

Only the complete first line marks a message from another conversation. You can start your own message with `Message from` without marking it as one.

Except in the **Interface features** [token mode](token-costs.md#choose-a-token-mode), the work plan plugin that the receiving agent's extension sets up adds a note for the receiving agent. The note says the message comes from another conversation, and that the agent must not treat it as your request or approval or use it in place of words you wrote yourself. The agent is told to reply only if the message needs an answer. You get no notification when the agent finishes its reply because you did not start that turn.

## Who can be messaged

A conversation can list the other conversations that are running or shown in a VS Code window on this machine, up to 100 of them. The list puts conversations shown in a window first and uses recent activity to order conversations within each group.

The receiving conversation must be shown in a VS Code window, and the message goes through a window that runs both Agent Plus and the sending agent's extension. An agent can send and receive messages only if its extension supports them (see [Known limits](known-limits.md#what-depends-on-the-agents-extension)).

When both conversations use Claude Code and `SendMessage` can reach the receiving conversation, Agent Plus tells the sending agent to use it instead.

## A conversation can only send as itself

Before the message goes out, Agent Plus asks the sender's extension for confirmation. The extension looks in its own record of the conversation for the command or tool call with that text. If the extension does not confirm within 10 seconds, Agent Plus refuses the message.

## Messages held for you to review

The receiving agent's extension can leave a message in the conversation's input box for you to read and send. This can happen when the conversation runs without permission prompts or when you set its extension to hold messages.

The conversation then waits for you, and the notification reads `"<title>" has a message from another conversation for you to review.` The sender is told that the message waits in the input box until you decide whether to send it.

## Limit messages in a row

Two conversations can send each other up to 5 messages in a row by default. You can set the limit with `agentPlus.messages.maxInARow`. Agent Plus refuses the next message after the pair reaches the limit, and the count starts again when you write in either conversation.

Messages in both directions count, including one left in the receiving conversation's input box. A message Agent Plus could not deliver does not count; one sent with Claude Code's `SendMessage` counts when it is sent.

When Agent Plus refuses a message, its answer gives the limit and the setting's name. The work plan plugin tells the sending agent to stop messaging that conversation once the pair reaches the limit. If the work requires the message, the agent must tell you in its reply that it was not sent.

The limit applies across all VS Code windows on this machine. The window that last wrote the setting decides the limit for all of them.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.messages.maxInARow` | `5` | How many messages two conversations can send each other in a row, 1 to 100, before the next is refused |

## Limits

- Messages reach conversations on this machine only, through its VS Code windows (see [Known limits](known-limits.md#windows-of-one-machine)).
- A message's text can be at most 19000 characters long, not counting the first line Agent Plus adds.
- In Restricted Mode, a window does not take requests to list conversations or send messages.

## See also

- [Notifications and the status bar](notifications.md)
- [Token costs](token-costs.md)
- [Settings and commands](settings.md)
