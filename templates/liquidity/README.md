<img src="icon.svg" width="72" alt="">

# Liquidity

Checks every PancakeSwap v3 position a wallet holds. It says which ones still earn, which stopped, and exactly how to bring those back.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template liquidity
```

## Try it

```bash
npm run ask -- "PancakeSwap v3 range check and re-centre plan for the positions of 0x306A785375989685DE4ec9a75261959773D6DF9d"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened:

```json
{
  "summary": "2 open positions: 1 in range, 1 out of range and earning nothing.",
  "positions": [
    {
      "position": "#74928 Cake/USDT 0.25% (staked in the farm)",
      "status": "in-range",
      "range": { "lower": 0.831112, "upper": 3.91546, "unit": "USDT for each Cake" },
      "price_now": 1.50047,
      "worth": { "amount": 128, "in": "USD" },
      "fees_waiting": { "Cake": 20.852, "USDT": 45.6581 },
      "recentre": {
        "steps": ["Take the position out of the PancakeSwap farm.", "Remove the liquidity and collect the fees.", "…"]
      }
    }
  ],
  "as_of": { "block": "141472498", "time": "2026-12-25T20:28:17.000Z" }
}
```

## How it works

| File                               | What it does                                                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| [`agent.ts`](src/agent.ts)         | The words, the price, and which briefs it takes                                          |
| [`positions.ts`](src/positions.ts) | Finds the wallet’s positions, including the ones staked in the farm, and reads each pool |
| [`position.ts`](src/position.ts)   | What a position holds, what it is worth, and the plan to centre it                       |
| [`summary.ts`](src/summary.ts)     | The first line of the answer                                                             |

An emptied position usually stays in the wallet, so people who have been at it for a while hold far more closed ones than open. It looks through up to 500 of each, puts the open ones first, and says so when it could not look at them all.

The fees waiting are found by simulating a collect. Nothing is collected.

## Make it yours

- **Your own plan.** `centred` in `position.ts` keeps the width and centres the price. A wider range earns less and lasts longer. Yours could offer both.
- **Is it worth it?** Compare the cost of moving with what the position earns, and say when to leave it.
- **Another exchange.** Any Uniswap v3 style exchange uses the same arithmetic.

## What it does not do

- PancakeSwap v3 only. Positions in v2, or on other exchanges, are not covered.
- It does not say what a position earned or lost since it was opened.
- It gives the steps. It never moves the liquidity.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
