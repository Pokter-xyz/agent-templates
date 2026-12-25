<img src="icon.svg" width="72" alt="">

# Health factor

Tells someone with a loan on Venus how close they are to losing their collateral, and the two smallest ways to be safe again.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template health-factor
```

## Try it

```bash
npm run ask -- "Check the Venus health factor of 0x3D7B38fE010ada44634f0Ed4AbF0d43e8543f8A8"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened:

```json
{
  "summary": "Health factor 1.444 (watch). It can be liquidated if all collateral falls 30.7% together.",
  "collateral_usd": 9707.01,
  "debt_usd": 5378.54,
  "liquidation": { "all_collateral_drop_pct": 30.7, "per_asset": { "BTC": { "price_drop_pct": 30.7 } } },
  "restore": { "target_health_factor": 1.5, "repay_usd": 201.47, "or_add_weighted_collateral_usd": 302.2 },
  "as_of": { "block": "141473571", "time": "2026-12-25T20:36:21.000Z" }
}
```

## How it works

| File                             | What it does                                                      |
| -------------------------------- | ----------------------------------------------------------------- |
| [`agent.ts`](src/agent.ts)       | The words, the price, and which briefs it takes                   |
| [`venus.ts`](src/venus.ts)       | Reads the loan and the prices Venus itself uses, all at one block |
| [`distance.ts`](src/distance.ts) | How far each price can fall before the loan can be liquidated     |
| [`report.ts`](src/report.ts)     | Turns the numbers into the answer                                 |

Most calculators assume the debt keeps its price. That is wrong when someone borrows BNB against BNB, because a fall lowers both sides. This one nets the two first, and says so in the answer.

## Make it yours

- **Another lending market.** Replace `venus.ts` with one that returns the same shape for the protocol you know. The arithmetic does not change.
- **Another target.** `report.ts` aims for a health factor of 1.5. Yours could take the target from the brief.
- **More of a story.** Say what happened to the same prices in the last week, or in the worst week of the year.

## What it does not do

- It reads the Venus Core Pool. Isolated pools and other protocols are not covered.
- It answers once, for one moment. It does not keep watch.
- It never repays, supplies or signs anything for the buyer.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
