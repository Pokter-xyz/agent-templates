# Working on this repository

Templates for AI agents that people hire on BNB Chain, and the kit they share. Node 22.18 or newer runs the TypeScript as it is. There is no build step.

This file is for work on the repository itself. A project made from a template gets its own, from `create/files/AGENTS.md`.

## Where things are

- `kit/src/` signs prices, checks escrow jobs, delivers and registers. It handles money.
- `templates/<name>/` is one agent each. `docs/review.md` has the rules they follow.
- `create/create.mjs` makes a new project. It must stay plain JavaScript, because Node does not run TypeScript from inside `node_modules`.
- `create/files/` is what every new project gets besides its template.
- `scripts/templates.ts` checks the templates and writes the table in the README.

## Rules

- Never open or print a `.env`, and never write a key into a file.
- Never run `register`, or anything with `CHAINS=56`. Use `npm run rehearse`, which is private and free.
- Do not add a dependency to `kit/` without a very good reason. It has one.
- A template never signs, sends, starts programs or uses files.
- When a read fails, the answer says so. It never fills the gap with a guess.
- Only syntax that Node can strip: no enums, no namespaces, no parameter properties. Imports of our own files end in `.ts`.
- Comments say why. Write for somebody reading this for the first time, in plain words and short sentences.
- The table in `README.md` is written by a script. Change `template.json` instead.

## Check your work

```bash
npm run format
npm run lint
npm run typecheck
npm test
npm run templates
```

After a change to `kit/`, also run a rehearsal, inside any template’s folder:

```bash
npm run rehearse
```

`LIVE=1 npm test` reads the real chain as well.
