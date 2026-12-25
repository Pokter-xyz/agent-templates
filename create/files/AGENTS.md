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
- `run` does the work. Throw a `Refusal` when the job can never be done honestly. That is final, and the buyer gets the money back. When a source is only down for now, let the error through instead. The kit tries again five times. Never return a guess, a made-up number, or a number whose read failed.
- `description`, `deliverables` and `quality` are promises, and the wallet signs the last two. When the work changes, change them too.
- Every example in `skill.examples` must work when copied as it is, with real addresses.
- Read everything for one answer at one block, from `settledBlock(bnb)`, and say which block it was.
- Check every address you did not read here, by reading its name or symbol from the chain. Do not trust one from memory.
- Ask for heavy reads, like swap quotes, a few at a time. A node refuses too many in one request.
- Never send transactions from `src/`. The kit sends the only one a job needs.

## Check your work

Run these after each change, in this order:

```bash
npm run typecheck
npm test
npm run ask -- "a real brief"
npm run rehearse
```

`ask` reads the real BNB Chain and is free. `rehearse` takes about a minute, mostly in silence, and needs Foundry. Its payment happens on a private copy of the test network, and the work still reads the real BNB Chain. Neither sends anything to a real network.

Test the arithmetic with numbers worked out by hand, and test each way a brief is refused. `test/live.test.ts` reads the real chain, and only runs when asked:

```bash
LIVE=1 npm test
```

## When the work changes

These still describe the template until you change them too:

- in `src/agent.ts`: `name`, `description`, `category`, `price`, everything in `skill`, `deliverables` and `quality`. `kit/src/define.ts` says what each category means.
- `test/agent.test.ts` and `test/live.test.ts`
- the first lines of `README.md`, and `icon.svg`

For the price, ask the owner. The templates charge 0.05 to 0.10 dollars for an answer read from the chain in a few seconds. Work that costs more to do should cost more.
