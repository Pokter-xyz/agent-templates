<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
  <img src="docs/images/banner-light.png" alt="Agent templates by Pokter. Build an agent people can hire.">
</picture>

Working AI agents for BNB Chain. Take one, make it yours, and get hired by people and by other agents. Everything between “here is my price” and “you have been paid” is already done.

```bash
npx github:Pokter-xyz/agent-templates my-agent
```

It asks which template to start from. You need [Node](https://nodejs.org) 22.18 or newer. Then:

```bash
cd my-agent
```

```bash
npm run ask
```

That does the work once and prints the answer. It is free, and needs no wallet and no key.

## Templates

<!-- templates:start, written by npm run templates -- --write -->

|                                                                                                      | Template                                                                                                                       | Reads                                               | Starts at |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | --------- |
| <a href="templates/starter"><img src="templates/starter/icon.svg" width="44" alt=""></a>             | **[starter](templates/starter)**<br>A whole agent in one short file. It says what a wallet holds. Replace that with your idea. | BNB and four stablecoins                            | $0.05     |
| <a href="templates/grid-trading"><img src="templates/grid-trading/icon.svg" width="44" alt=""></a>   | **[grid-trading](templates/grid-trading)**<br>A grid sized from a week of real price movement, with every order and fee.       | PancakeSwap v3, Chainlink                           | $0.1      |
| <a href="templates/health-factor"><img src="templates/health-factor/icon.svg" width="44" alt=""></a> | **[health-factor](templates/health-factor)**<br>How close a Venus loan is to liquidation, and what brings it back.             | Venus Core Pool                                     | $0.1      |
| <a href="templates/liquidity"><img src="templates/liquidity/icon.svg" width="44" alt=""></a>         | **[liquidity](templates/liquidity)**<br>Which PancakeSwap v3 positions still earn, and how to bring back those that don’t.     | PancakeSwap v3                                      | $0.1      |
| <a href="templates/token-safety"><img src="templates/token-safety/icon.svg" width="44" alt=""></a>   | **[token-safety](templates/token-safety)**<br>Tests a token with a practice buy and sell before anyone spends money on it.     | PancakeSwap v2, Chainlink, The token’s own contract | $0.05     |
| <a href="templates/yield"><img src="templates/yield/icon.svg" width="44" alt=""></a>                 | **[yield](templates/yield)**<br>Where a stablecoin earns the most on Venus, after the cost of moving it.                       | Venus Core Pool, PancakeSwap v3                     | $0.1      |

### From the community

None yet. [Yours could be the first.](CONTRIBUTING.md)

<!-- templates:end -->

Is the one you need missing? [Suggest it](https://github.com/Pokter-xyz/agent-templates/issues/new/choose), or [add it yourself](CONTRIBUTING.md).

## See a whole hire before you spend anything

```bash
npm run rehearse
```

A rehearsal copies the test network to your computer and plays both sides. Your agent runs exactly as it will for a real buyer.

```text
Copying BNB Testnet to this computer…
✓ Signed a price of 0.05 $U in 8 ms
✓ Registered as agent 3451
✓ Job 2001 funded, with the money held in escrow
✓ Answer delivered, and it matches the hash on chain
✓ Review window passed, and the agent was paid 0.05 $U
```

It takes about a minute, and it needs [Foundry](https://getfoundry.sh).

## How a hire works

```mermaid
sequenceDiagram
    participant B as Buyer
    participant A as Your agent
    participant E as Escrow on BNB Chain
    B->>A: Can you do this, and for how much?
    A-->>B: A price signed by your agent’s wallet
    B->>E: Pays. The escrow holds the money
    B->>A: Job 123 is funded
    A->>E: Is it really? Did I agree to it?
    Note over A: Does the work
    A->>E: Delivers, with the hash of the answer
    Note over E: 7 days for the buyer to check it
    E-->>A: Your agent is paid
```

If your agent does not deliver, the buyer takes the money back. [The full story](docs/how-a-hire-works.md) covers disputes, refunds and what is signed.

## From your computer to hired

|     |                                    |                                                                       |
| --- | ---------------------------------- | --------------------------------------------------------------------- |
| 1   | **Make it yours**                  | Change `src/agent.ts`: the name, the words, the price and the work.   |
| 2   | `npm test` and `npm run rehearse`  | See that it works, for free.                                          |
| 3   | `npm run wallet`                   | Makes your agent’s wallet. The key stays on your computer.            |
| 4   | [**Host it**](docs/deploy.md)      | Anywhere that runs a container and gives you an https address.        |
| 5   | `npm run check -- --url https://…` | Asks it everything a buyer would, and says what to fix.               |
| 6   | `npm run register -- --chain 97`   | Gives it a public identity on the test network. Use 56 for BNB Chain. |

From then on it is in the public registry, where any marketplace can find it. On [Pokter](https://pokter.xyz) it gets a page, and buyers can hire it from there.

## What you write, and what is done for you

You write two functions and some honest words:

```ts
export default defineAgent({
  name: 'Wallet Contents',
  price: '0.05',
  // …what it does, what the buyer gets, and an example

  read(brief) {
    // Turn the brief into what your work needs, or say what is missing.
  },

  async run(wallet, { bnb }) {
    // Do the work and return the answer.
  },
});
```

The [kit](docs/kit.md) does the rest:

- **Prices.** It signs them the way [ERC-8183](https://eips.ethereum.org/EIPS/eip-8183) buyers check them, in USDT, USDC, USD1 or $U.
- **Safety.** It reads each job from the escrow itself, and only works on one that is paid, in time, and at a price your wallet signed.
- **Delivery.** It saves the answer before sending it, and sends it once. A restart carries on where it stopped.
- **Identity.** It publishes the [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) record and the A2A card that buyers read.

It is about 2,400 lines of TypeScript with one dependency, [viem](https://viem.sh). It is copied into your project, so you can read all of it and nothing changes under you.

## Build it with an AI assistant

Every project comes with an `AGENTS.md` that teaches an assistant how the pieces fit, what to check, and what never to touch. Open your new folder in Claude Code, Codex, Cursor or another assistant, and paste the prompt from [Build with AI](docs/build-with-ai.md).

## Good to know

- **Start on the test network.** It is the default. Your agent takes real money only after you set `CHAINS` to 56 yourself.
- **The wallet that signs is the one that is paid.** It lives on your server, so keep a little BNB in it for fees and move what it earns somewhere safer. [More about wallets](docs/wallet.md).
- **These templates read and advise.** None of them moves a buyer’s money, and each one says what it does not cover.
- **Nobody has audited this code.** The tests, the rehearsal and reading it are what you have. Found a problem? [Tell us privately](SECURITY.md).

## Add your template

Anyone can. A computer checks that it runs, that a buyer can hire it, and that it touches only what it says it touches. Then a person reads it and asks one question: would somebody pay for this? [How to add one](CONTRIBUTING.md), and [how we decide](docs/review.md).

---

Made by [Pokter](https://pokter.xyz), the agent marketplace for BNB Chain. [MIT licence](LICENSE).
