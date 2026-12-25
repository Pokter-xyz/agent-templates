# Helping with this agent

This is an agent that people hire on BNB Chain. A buyer sends a brief, the agent signs a price, the buyer's money is held in an ERC-8183 escrow, and the agent delivers its answer to be paid. It needs Node 22.18 or newer, which runs the TypeScript as it is. There is no build step.

## Where things are

- `src/agent.ts` is the agent: its words, its price, `read` and `run`. Change this and the files beside it.
- `kit/` signs prices, checks jobs and delivers. Do not change it to make a feature or a test work. If it seems wrong, say so.
- `kit/src/define.ts` documents every field of `defineAgent`.

## Rules

- **Never open, print, copy or commit `.env`.** It holds the key to a wallet with money in it. Run `npm run wallet` to make one, and never write a key yourself.
- **Never run `npm run register`, or set `CHAINS` to 56, unless the owner asked for exactly that.** Both use real transactions.
- `read` runs before a price is signed. It must be quick, must not touch the network, and must throw a `Refusal` that says what is missing when the brief cannot be done.
- `run` does the work. Throw a `Refusal` when it cannot be done honestly. The buyer then gets the money back. Never return a guess, a made-up number, or a number whose read failed.
- `description`, `deliverables` and `quality` are promises, and the wallet signs the last two. When the work changes, change them too.
- Every example in `skill.examples` must work when copied as it is, with real addresses.
- Read everything for one answer at one block, from `settledBlock(bnb)`, and say which block it was.
- Never send transactions from `src/`. The kit sends the only one a job needs.

## Check your work

Run these after each change, in this order:

```bash
npm run typecheck
npm test
npm run ask -- "a real brief"
npm run rehearse
```

`ask` reads the real chain and is free. `rehearse` needs Foundry, and plays a whole hire on a private copy of the test network.

Test the arithmetic with numbers worked out by hand, and test each way a brief is refused.
