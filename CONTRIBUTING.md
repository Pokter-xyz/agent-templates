# Add your template

Templates come from people who know something worth paying for. If that is you, this is how to share it.

By taking part you agree to [be decent to each other](CODE_OF_CONDUCT.md).

## Before you write it

[Suggest it first](https://github.com/Pokter-xyz/agent-templates/issues/new?template=template.yml). It takes two minutes, and it saves you from building something we would turn down or someone else has started. We look for four things:

1. **Somebody would pay for it.** You can say who, and what they would do with the answer.
2. **It has a right answer.** Two honest people would agree whether the agent got it right.
3. **It is not here already.** A better version of a template we have is a change to that one.
4. **It can be read in one sitting.** A template is somewhere to start. A finished product is hard to start from.

## Make it

You need [Node](https://nodejs.org) 22.18 or newer, and [Foundry](https://getfoundry.sh) for the rehearsal. Fork this repository, clone your fork, and run:

```bash
npm install
```

Start from the smallest one that works:

```bash
cp -R templates/starter templates/my-template
```

Rename it in `package.json` and `template.json`, set `"tier": "community"`, and put your GitHub name in `author`. Then write the agent.

A template is this, and nothing else:

| File                 | What it is                                                  |
| -------------------- | ----------------------------------------------------------- |
| `src/agent.ts`       | The agent, and any files beside it that keep it readable    |
| `test/agent.test.ts` | Tests that need no network, with numbers worked out by hand |
| `test/live.test.ts`  | One test that reads the real source                         |
| `README.md`          | The same parts as the others, with a real answer in it      |
| `icon.svg`           | A plain square picture                                      |
| `template.json`      | What it is, what it costs, and everything it talks to       |
| `package.json`       | Its scripts and dependencies, each at one exact version     |

The rules a computer checks, and the ones a person checks, are in [How we decide](docs/review.md).

## Check it

```bash
npm run templates -- --write
```

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

Then, inside your template’s folder:

```bash
npm run ask
```

```bash
npm run rehearse
```

Open a pull request when all of them pass. The form asks for the answer your agent gave.

## What happens next

The checks run by themselves. Then somebody from Pokter reads your template. We aim to do it within a week. The answer is yes, not yet, or no, always with the reason. When it goes in, your name is beside it in the README.

You keep an eye on it afterwards. The live tests run every week. When yours breaks we open an issue and mention you. If nobody has fixed it after 30 days, we take the template out. It is still in the history, and it can come back.

## Fix or improve something

Small fixes can go straight to a pull request. For a change to `kit/`, open an issue first. Every agent carries a copy of it, and it handles money, so it changes slowly.

Found something that could cost somebody money? Do not open an issue. [Tell us privately](SECURITY.md).

## Commits

Say what changed for the person using it: “Refuse a token with no pool”, not “fix bug”. Keep each one small.

Your work is shared under the [MIT licence](LICENSE), like the rest.
