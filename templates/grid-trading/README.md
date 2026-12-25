<img src="icon.svg" width="72" alt="">

# Grid trading

Plans a grid for BNB, ETH, BTC or CAKE from how much the price really moved last week, and shows every order and every fee before anyone trades.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template grid-trading
```

## Try it

```bash
npm run ask -- "Grid plan for BNB with 1000 USDT"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened to two orders of each kind:

```json
{
  "summary": "A BNB grid from 410.955 to 523.664 with 32 steps of 0.76%. Each round trip earns about 0.231 USDT after fees.",
  "range": {
    "lower": 410.955,
    "upper": 523.664,
    "why": "where the price stays about nine times in ten over 7 days, moving 2.78% a day"
  },
  "grid": {
    "buy_orders": [{ "price": 456.925, "usdt": 31.25 }, { "price": 460.398, "usdt": 31.25 }],
    "sell_orders": [{ "price": 467.426, "BNB": 0.0673639 }, { "price": 470.979, "BNB": 0.0673639 }]
  },
  "after_fees": {
    "per_round_trip_pct": 0.74,
    "if_price_falls_out": "Every buy fills. You hold 2.22802 BNB, worth 915.61 USDT at the bottom of the range, and any fall below it is yours."
  },
  "as_of": { "block": "141473574", "time": "2026-12-25T20:36:22.000Z" }
}
```

## How it works

| File                         | What it does                                                            |
| ---------------------------- | ----------------------------------------------------------------------- |
| [`agent.ts`](src/agent.ts)   | The words, the price, and which briefs it takes                         |
| [`market.ts`](src/market.ts) | The deepest PancakeSwap v3 pool, and a week of hourly Chainlink prices  |
| [`plan.ts`](src/plan.ts)     | The range, the steps, the orders, and what each outcome leaves you with |

A step that is smaller than two fees loses money every time it trades. This one never picks such a step, and warns when the buyer asks for one.

A brief can give a range (`600-800` or `±10%`), a number of grids and a number of days. Anything left out is worked out from the market.

## Make it yours

- **More assets.** Add the token and its Chainlink feed in `market.ts`.
- **Another way to choose the range.** `chooseRange` in `plan.ts` is one short function.
- **Show how it would have gone.** The week of prices is already there. Play the grid over it, and say plainly that the past is not a promise.

## What it does not do

- It is a plan. It does not place an order, and it does not run the grid.
- Last week’s movement is not a forecast. Prices leave ranges.
- Gas, and slippage on small orders, are not counted.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
