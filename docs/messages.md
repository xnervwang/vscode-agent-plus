# Messages between conversations

One of your conversations can send a message to another conversation on this machine, even if they use different agents. Agent Plus types the message into the receiving conversation through the VS Code window that shows it, with a first line that names the sender.

## How a message arrives

If the receiving conversation is idle, the message starts a new turn, unless its extension [holds it for you](#messages-held-for-you-to-review). If a turn is already in progress, the agent takes the message during that turn or once it ends, depending on the agent. The first line is `Message from "<title>" (<key>), not from the user:`, and the message text starts on the next line. `<key>` is the sender's `<agent id>:<session id>`.

Only the complete first line marks a message from another conversation. You can start your own message with `Message from` without marking it as one.

Except in the **Interface features** token mode, the work plan plugin tells the receiving agent to treat the message as a request from another conversation. It does not carry your request or approval, and it does not count as a message you wrote. The agent is told to reply only if the message needs an answer. You get no notification when the agent finishes its reply because you did not start that turn.

## Who can be messaged

A conversation can list the other conversations that are running or shown in a VS Code window on this machine, up to 100 of them. The list puts conversations shown in a window first and uses recent activity to order conversations within each group.

For delivery, the receiving conversation must be shown in a VS Code window. The message goes through a window that runs both Agent Plus and the sending agent's extension. Which agents can send and receive messages depends on their extensions.

If Claude Code's own `SendMessage` can reach one Claude Code conversation from another, Agent Plus tells the sending agent to use `SendMessage` instead. A message can contain at most 19000 characters.

## A conversation can only send as itself

Before Agent Plus sends a message, the sending agent's extension must confirm from its own record of the call that the conversation asked to send that text. If the extension does not confirm within 10 seconds, Agent Plus refuses the message. No program can send a message in another conversation's name.

## Messages held for you to review

The receiving agent's extension can leave a message in the conversation's input box for you to read and send. This can happen when the conversation runs without permission prompts or when you set its extension to hold messages.

The conversation then counts as waiting for you. The notification reads `"<title>" has a message from another conversation for you to review.` The sender is told that the message is in the input box and that you decide whether to send it.

## Limit the messages in a row

Two conversations can send each other up to 5 messages in a row by default. You can set the limit with `agentPlus.messages.maxInARow`. Agent Plus refuses the next message after the pair reaches the limit. The count starts again when you write in either conversation.

Messages in both directions count, including messages sent with Claude Code's `SendMessage`. A message left in the input box counts. A message that does not reach the receiving conversation does not count.

When Agent Plus refuses a message, it gives the sending agent the limit and the setting's name. It tells the agent to stop and tell you about the limit, without trying to get the message through by rewording it.

The limit applies across all VS Code windows on this machine. The last window to write the setting sets the limit for all of them.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.messages.maxInARow` | `5` | How many messages two conversations can send each other in a row, 1 to 100, before the next is refused |

## Limits

- Messages reach conversations on this machine only, through its VS Code windows (see [Known limits](known-limits.md#windows-of-one-machine)).
- In Restricted Mode a window takes no message requests.

## See also

- [Notifications and the status bar](notifications.md)
- [Token costs](token-costs.md)
- [Settings and commands](settings.md)
