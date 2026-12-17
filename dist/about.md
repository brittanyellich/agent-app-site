# What makes an agent app?

Say “save this book” to your agent. Later, see it in your reading list. Three layers sit between those two moments.

## The view

The view is where you interact. It can be a terminal, a mobile app, a web app, or your agent itself.

- Any app that can read the same records can show them.
- Your agent can be the only view you need.
- Switching views doesn’t mean moving your data.

## MCP

Model Context Protocol is an open standard that connects your agent to the tools an app offers. It’s how your agent uses the app.

- An app describes its tools and what each one needs.
- Your agent picks the right tool for what you asked.
- You decide which apps your agent can use.

## The Atmosphere

The Atmosphere is the network of apps built on [AT Protocol](https://atproto.com/). Your data lives in your own account, and apps read and write records there.

- Records follow shared schemas called lexicons.
- Apps that know a lexicon can read compatible records they have access to.
- Your records stay in your account when you change apps.

[Explore agent apps](/apps.md) · [Build an agent app with Agent App Kit](https://github.com/brittanyellich/agent-app-kit)
