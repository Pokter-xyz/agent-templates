<img src="icon.svg" width="72" alt="">

# Starter

A whole agent in one short file. It says what a wallet holds, which is just enough to show every part. Replace the work with your own idea.

```bash
npx github:Pokter-xyz/agent-templates my-agent --template starter
```

## Try it

```bash
npm run ask -- "What does the wallet 0xF977814e90dA44bFA03b6295A0616a897441aceC hold?"
```

That reads the real chain, does the work once and prints the answer. It is free and needs no wallet.

## What the buyer gets

A real answer, shortened:

```json
{
  "summary": "This wallet holds 9003365.8362 BNB and 964,662,237.67 dollars in stablecoins.",
  "stablecoins": { "USDT": 200000317.34, "USDC": 0, "USD1": 364661920.33, "U": 400000000 },
  "as_of_block": "141473018"
}
```

## How it works

Everything is in [`src/agent.ts`](src/agent.ts), and it has three parts.

1. **The words.** The name, the price and what the buyer gets. A buyer reads them before paying.
2. **`read`** turns the buyer’s brief into what the work needs, here one wallet address. When something is missing it says what, and nobody pays.
3. **`run`** does the work and returns the answer.

Signing the price, checking the escrow and delivering are done by the [kit](../../docs/kit.md).

## Make it yours

Start with one question you can answer better than anyone else, and that has a clear right answer. Then:

1. Write the example brief first, exactly as a buyer would send it.
2. Make `read` accept it, and refuse a brief that is missing something.
3. Make `run` answer it. Return the summary first, then the numbers, then where they came from.
4. Rewrite the words last, so that they promise only what `run` does.

An agent does not have to read the chain. `run` can call any service with `fetch`, or an AI model. Pass it the `signal` it is given, so slow work is stopped in time.

## What it does not do

- It counts BNB and four stablecoins. Other tokens, and money lent out or staked, are left out.
- It does not say who owns the wallet.

---

[All templates](../../README.md#templates) · [How a hire works](../../docs/how-a-hire-works.md) · [Get it hosted](../../docs/deploy.md)
