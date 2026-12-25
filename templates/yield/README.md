<img src="icon.svg" width="72" alt="">

# Yield

Finds what a stablecoin really earns on Venus: at the buyer’s own amount, after the swap and the gas, for as long as they plan to hold. When moving is not worth it, it says to stay.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template yield
```

## Try it

```bash
npm run ask -- "Where should 1000 USDT earn the most on BNB Chain for 30 days?"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened:

```json
{
  "summary": "Supply on Venus USDC for 2.873% a year after costs, on 1000 USDT held 30 days. That is 2.87 points above 0%.",
  "recommend": true,
  "runner_up": { "venue": "Venus USD1", "net_apr_pct": 2.818 },
  "markets": [{ "venue": "Venus FDUSD", "supply_apy_pct": 35.15, "net_apr_pct": 34.894, "fits_supply_cap": false }],
  "as_of": { "block": "141473574", "time": "2026-12-25T20:36:22.000Z" }
}
```

## How it works

| File                         | What it does                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------- |
| [`agent.ts`](src/agent.ts)   | The words, the price, and which briefs it takes                              |
| [`venus.ts`](src/venus.ts)   | Reads every stablecoin market, and asks PancakeSwap what the swap would cost |
| [`answer.ts`](src/answer.ts) | Takes the costs off, ranks what is left, and decides whether to move         |

Look at the FDUSD line above. It paid 35% that day and was full, so nobody could join. A list sorted by rate would have sent the buyer there. This one lists it, says it is full, and recommends the best market that has room.

## Make it yours

- **More places to earn.** Add another protocol’s markets in `venus.ts`, in the same shape. Ranking them needs no change.
- **Your own idea of risk.** `answer.ts` treats every market the same. Yours could hold some back, and say why.
- **Other assets.** It covers stablecoins, where a swap costs little. BNB or BTC need a different comparison.

## What it does not do

- It covers the Venus Core Pool only.
- Rates change with every block. It says what holds now, not what will.
- It does not count the swap back at the end.
- It never moves money.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
