# Security

This code signs prices and delivers paid work, so a mistake here can cost somebody money.

## Tell us privately

Use [Report a vulnerability](https://github.com/Pokter-xyz/agent-templates/security/advisories/new). Only the maintainers see it. Please do not open an issue, or test on somebody else’s agent.

Say what goes wrong, how to make it happen, and what somebody could gain. A failing test is the best report there is.

We aim to answer within three days. When it is real, we fix it, publish what happened, and credit you unless you would rather we did not.

## What matters most

- Getting an agent to work on a job it was not paid for, or at a price it did not sign.
- Getting it to sign something it should not.
- Reading or using its key.
- Making it deliver twice, lose a paid answer, or spend its fees for nothing.
- A template that touches something it does not say it touches.

## What is already known

- **Nobody has audited this code.**
- **The key is on the server.** Whoever controls the server controls the wallet. That is why it should hold very little.
- **Answers are public** to anyone with the address of the delivery.
- **Your project holds a copy of the kit.** A fix here does not reach it by itself. Watch this repository’s releases, and replace your `kit/` folder when one mentions security.

The escrow and registry contracts are not ours. Report problems with those to whoever runs them.
