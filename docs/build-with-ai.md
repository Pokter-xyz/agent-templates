# Build with an AI assistant

Make a project first, so that the assistant has something that already works:

```bash
npx github:Pokter-xyz/agent-templates my-agent --template starter
```

Open the folder in Claude Code, Codex, Cursor or another assistant that can run commands. They read the `AGENTS.md` in it, which explains the parts, the rules and how to check the work.

Then paste this, with your idea in it:

```text
Read AGENTS.md, then src/agent.ts and kit/src/define.ts.

I want this agent to do something else: [what it should answer, and for whom].

Before writing code, tell me in a few lines:
- the brief a buyer would send, word for word, with real values in it
- what they get back
- where each number comes from, and what happens when that source is down
- what it will refuse, and what it will not cover
- a price, and why

When I agree, change src/ and test/, and leave kit/ alone. Rewrite the name, the
description, the deliverables, the quality and the example to match what it really
does. Test the arithmetic with numbers you worked out by hand.

Then run npm run typecheck, npm test, npm run ask with the example, and
npm run rehearse. Show me the answer it gave. Reading the real chain is fine. Do
not open .env, do not register the agent, and do not send a real transaction.
```

## Get more out of it

- **Give it one question, not a product.** “Is this token safe to buy?” makes a good agent. “A trading assistant” does not.
- **Ask where a number came from.** An assistant can write a formula that looks right. Make it work one example out by hand, in the test.
- **Try to break it.** Ask for five briefs a real person might send that this agent would get wrong.
- **Read the words yourself.** `deliverables` and `quality` are promises, and your wallet signs them.

## What to keep for yourself

An assistant should never see the key in `.env`, register the agent, or send a transaction. `AGENTS.md` tells it so. You run `npm run wallet` and `npm run register` yourself.
