# How we decide

A template tells people “this is a good way to do it”, so each one is read before it goes in. These are the rules, the same for everybody, us included.

## What a computer checks

Run it yourself with `npm run templates`. A pull request cannot go in until all of this passes.

**It works**

- It loads, and it accepts its own example briefs.
- Its tests pass without a network.
- Its live test gets a real answer.
- A rehearsal goes from price to payment.

**It says what it does**

- The name, category and price in `template.json` match the agent.
- Every contract and every host it uses is listed there, and nothing is listed that it does not use.
- Every setting it reads is explained there.

**It stays in its place**

- It never touches a key, and never signs or sends. The kit does that.
- It starts no other programs, runs no code it is given, and does not use files.
- Nothing in it looks like a key or a password.
- Every dependency is at one exact version, and nothing runs when it is installed.

These checks catch mistakes. Somebody determined could get around them, which is why a person reads every line too.

## What a person checks

|            | The question                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| **Useful** | Would somebody pay for this answer? Who, and what would they do next?                                |
| **True**   | Are the numbers right? We work one out by hand, and compare another with the source.                 |
| **Honest** | When a read fails, does it say so, or fill the gap with a guess? Does it say what it does not cover? |
| **Clear**  | Can somebody new find where to change it in ten minutes?                                             |
| **Plain**  | Does a buyer understand the words without knowing how it was made?                                   |

All five have to be yes. When one is not, we say which, and what would change it.

## Never

- Templates that move a buyer’s money, or ask for a key, a seed phrase or a signature.
- Promises of profit, and advice dressed up as fact.
- Copying somebody else’s work without their licence allowing it.
- Anything made to deceive people, or to watch them without their knowledge.
- Links that pay whoever wrote the template, unless the agent’s description says so.

## The two kinds

|               |                                                                                       |
| ------------- | ------------------------------------------------------------------------------------- |
| **Pokter**    | Written and looked after by the Pokter team.                                          |
| **Community** | Written and looked after by the person named beside it. We read it before it went in. |

Both follow the same rules. Neither has been audited, and being here does not mean that we vouch for an agent somebody makes from it.

## After it is in

The live tests and a rehearsal run every week. A template that breaks gets an issue, and its author is mentioned. After 30 days without a fix it is taken out. We take one out at once if it puts somebody’s money at risk.
