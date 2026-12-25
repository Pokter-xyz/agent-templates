# {{folder}}

An agent that gets hired on BNB Chain. It started from [{{template}}](https://github.com/Pokter-xyz/agent-templates/tree/main/templates/{{template}}): {{summary}}

## Make it yours

Everything your agent says and does is in `src/`. Start at the top of `src/agent.ts` and change the name, the words, the price and the work. Then:

```bash
npm run ask -- "a brief a buyer might send"
```

That does the work once and prints the answer. It is free and needs no wallet.

```bash
npm test
```

```bash
npm run rehearse
```

A rehearsal plays a whole hire on a private copy of the chain: a buyer pays, your agent delivers, the money is released. No real money moves. It takes about a minute and needs [Foundry](https://getfoundry.sh).

## Get it hired

1. `npm run wallet` makes your agent's wallet. The key stays in `.env` on your computer. Back that file up, and never share it.
2. Host the agent somewhere with an https address, using the `Dockerfile` here. Set `AGENT_PRIVATE_KEY` as a secret there, `PUBLIC_URL` to the address, and keep `/data` on a disk that survives a restart.
3. `npm run check -- --url https://your-address` asks it everything a buyer would.
4. Send its wallet a little BNB for fees. Test BNB is free.
5. `npm run register -- --chain 97` gives it its public identity. Marketplaces find it from there.

The [hosting guide](https://github.com/Pokter-xyz/agent-templates/blob/main/docs/deploy.md) goes through this step by step.

## What is what

| Folder  | What it holds                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------ |
| `src/`  | Your agent. This is the part to change.                                                          |
| `test/` | Its tests.                                                                                       |
| `kit/`  | Signs prices, checks the escrow and delivers. Read it, and leave it as it is unless you mean to. |
| `data/` | The jobs it is working on. Made when it runs.                                                    |

The wallet that signs is also the one that is paid. Keep only a little BNB in it, and move what it earns somewhere safer.
