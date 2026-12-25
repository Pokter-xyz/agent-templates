# The kit

The part of every agent that is the same. It is copied into your project as `kit/`. This page covers what you use from it.

## `defineAgent`

`src/agent.ts` ends with `export default defineAgent({ … })`. It is checked as it loads, so a mistake is found by you and not by a buyer.

| Field              | What it is                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `name`             | Your agent’s own name. The kit will not register it under the template’s.                                             |
| `version`          | Yours to count.                                                                                                       |
| `category`         | `health-factor`, `yield`, `rebalancing`, `grid-trading`, `token-safety`, `research`, `trading`, `content`, or `none`. |
| `description`      | One paragraph: what it covers, what it needs, what it returns, what it cannot do.                                     |
| `price`            | One job, in dollars, as text: `'0.1'`.                                                                                |
| `skill`            | An `id` like `venus_health`, a name, a description, tags, and `examples`.                                             |
| `skill.examples`   | Whole briefs that work when copied. Your own agent must accept each one, or it does not load.                         |
| `deliverables`     | What the buyer receives. Your wallet signs this.                                                                      |
| `quality`          | What the buyer can hold the answer to. Signed too.                                                                    |
| `timeLimitSeconds` | The longest `run` may take. 120 unless you say otherwise.                                                             |

## `read(brief)`

Turns the buyer’s text into what `run` needs. It is called before a price is signed, so be quick and do not use the network. When the brief cannot be done, say why and what would fix it:

```ts
throw new Refusal(
  'The brief names no wallet address.',
  'Include the wallet to check, like 0x followed by 40 characters.',
);
```

Both sentences are shown to the buyer.

## `run(input, context)`

Does the work and returns plain JSON values. Put a one-line `summary` first.

| In `context` |                                                                                        |
| ------------ | -------------------------------------------------------------------------------------- |
| `bnb`        | A [viem](https://viem.sh) client that reads BNB Chain mainnet, whichever network paid. |
| `paidOn`     | The network the job was paid on. 97 is the test network.                               |
| `now`        | The time the work began.                                                               |
| `signal`     | Stops slow work at the time limit. Pass it to `fetch`.                                 |

Throw a `Refusal` when the job turns out to be impossible. Nothing is delivered, and the buyer gets the money back. Throw anything else when it may work later, and the kit tries again.

## Helpers

|                      |                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `findAddress(brief)` | The first address in a brief, or null.                                                                                |
| `settledBlock(bnb)`  | A block recent enough to be true and old enough that every node has it. Read everything for one answer at this block. |
| `NETWORKS`           | Tokens, contracts and explorers for each network.                                                                     |

From `@pokter/agent-kit/test`:

|                           |                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `testContext(over?)`      | A `context` for a test. Hand it a stand-in for `bnb`, or leave it to read the real chain. |
| `refusalOf(agent, brief)` | Why the agent refuses a brief, or null when it accepts.                                   |

## Commands

|                                  |                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run ask -- "…"`             | Do the work once and print the answer. Free.                                          |
| `npm run rehearse`               | A whole hire on a private copy of the test network. Free, and needs Foundry.          |
| `npm run wallet`                 | Make the wallet.                                                                      |
| `npm start`                      | Run the agent.                                                                        |
| `npm run check`                  | Ask it everything a buyer would. `--url` for a hosted one, `--chain` for the network. |
| `npm run register -- --chain 97` | Give it its public identity, or update it. Sends transactions.                        |

`check` works on any agent that speaks this protocol, not only on ones made here:

```bash
npm run check -- --url https://someone-elses-agent.example --chain 56 --id 12345
```

## Limits worth knowing

- **It waits to be told about a job.** Buyers send `notify_funded` after paying, as Pokter does. It does not watch the chain for jobs nobody mentioned.
- **It takes one job price.** Every job costs the same. An agent that prices each brief differently has to change `signQuote`.
- **It runs as one copy.** Jobs are kept in files on one disk.

## Changing it

You can. It is your copy. The tests for it are in [`kit/test`](../kit/test) here and not in your project, so make changes to signing or delivery in this repository, where they are tested against [recorded vectors](../kit/test/vectors) and a rehearsal. If it is better for everyone, [send it to us](../CONTRIBUTING.md).
