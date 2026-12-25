<img src="icon.svg" width="72" alt="">

# Token safety

Tests a token before anyone spends money on it. It practises a real buy and a real sell, inside one read of the chain, and says Safe, Caution or Avoid with every reason.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template token-safety
```

## Try it

```bash
npm run ask -- "Check the BNB Chain token 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 before a buy: is it safe to trade, and why?"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened:

```json
{
  "symbol": "Cake",
  "verdict": "Caution",
  "reasons": [
    { "level": "ok", "finding": "A practice buy and sell both worked. Buying takes 0% and selling takes 0%." },
    {
      "level": "caution",
      "finding": "Its owner, the contract 0x73feaa1eE314F8c655E354234017bE2193C9E24E, can: mint more. That contract acts only as its own code allows, so look at what it is."
    },
    { "level": "ok", "finding": "Its PancakeSwap v2 pool holds about 14,432,074 USD." }
  ],
  "as_of": { "block": "141472783", "time": "2026-12-25T20:30:26.000Z" }
}
```

## How it works

| File                                         | What it does                                                |
| -------------------------------------------- | ----------------------------------------------------------- |
| [`agent.ts`](src/agent.ts)                   | The words, the price, and which briefs it takes             |
| [`trade.ts`](src/trade.ts)                   | The practice buy and sell                                   |
| [`token.ts`](src/token.ts)                   | The owner, what they can do, the pool, and who can empty it |
| [`verdict.ts`](src/verdict.ts)               | What counts as a problem                                    |
| [`TradeProbe.sol`](contracts/TradeProbe.sol) | The small contract that does the practising                 |

Some tokens can be bought and never sold. Reading the code does not always show it, so this one tries. It asks a node to pretend that `TradeProbe` exists and has 0.01 BNB, buys the token, sells it back, and compares what arrived with what was promised. The node answers and forgets. Nothing is deployed, sent or spent.

The compiled contract is in [`probe-code.ts`](src/probe-code.ts), with the command to check it against its source.

## Make it yours

- **Your own rules.** `verdict.ts` is a list of short rules with their limits at the top. Change what is a caution and what is a no.
- **More pools.** It tests trades on PancakeSwap v2. Many newer tokens trade on v3.
- **Who holds it.** With an index of the chain you could add the biggest holders, which this cannot see.

## What it does not do

- Safe means none of these problems were found. It does not mean the token is worth buying.
- An owner can change a token after the check.
- Pools on PancakeSwap v3 and other exchanges are not tested.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
