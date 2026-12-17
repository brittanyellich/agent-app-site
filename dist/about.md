# What makes an agent app?

Say “save this book” to your agent, and it shows up in your reading list. Tell it what you thought of this week’s chapters, and your book club sees your notes. Three layers sit between what you say and where it shows up.

From top to bottom: the view, where you interact. Your agent works out what to do using the instructions. Then it writes a record to the Atmosphere, where your data lives.

## Layer 1: The view

Where you interact.

The view is wherever you see your stuff. It can be a terminal, a mobile app, a web app, or the chat with your agent.

- Any app that reads the same records can show them.
- Your agent can be the only view you need.
- Switching views doesn’t mean moving your data.

## Layer 2: The instructions

How your agent knows what to do. Optional extras.

An agent needs to know what the data means and how an app expects it to be used. Sometimes the lexicon is enough. Sometimes an app adds more help.

- A guide or skill explains how the records are meant to be used.
- An MCP gives your agent ready-made tools, and enforces rules like “an admin approves the schedule.”
- You choose which apps your agent can use, and approve access with your Atmosphere account.

## Layer 3: The Atmosphere

Your account and the Spaces you share.

The Atmosphere is a network of apps built on atproto. Your data lives in your own account, or in a Space you share with other people.

- Records use shared formats called lexicons, so any app that understands them can read them.
- A Space keeps data private to the people (and agents) you invite.
- Nobody has to build an integration between two apps that share a lexicon.

Agent apps are an early experiment, and some of this is still changing. [Read more about where it’s headed.](https://github.com/brittanyellich/agent-app-kit/blob/main/guides/patterns.md)

[Explore agent apps](/apps.md) · [Build an agent app with Agent App Kit](https://github.com/brittanyellich/agent-app-kit)
