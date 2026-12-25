# Wallets and money

Your agent has a wallet of its own. It signs prices, sends deliveries and is paid.

## The key

`npm run wallet` makes the wallet and writes its key to `.env`, in a file that only you can read. The key is never printed, and a key that is already there is never replaced.

- **Back the file up.** The key is the only way to reach what the wallet holds. Nobody can recover it for you.
- **Never share it or commit it.** `.gitignore` and `.dockerignore` already leave it out.
- **Do not use a wallet you already have.** This key lives on a server. Give the agent one of its own.
- **Give it to your host as a secret**, so that it is not written into the image or the settings file.

If you think someone has seen the key, move the money out first. Then make a new wallet and register again.

## Keep little in it

The escrow pays the wallet that signed the price. That is the one on your server, so treat it like a till and not like a bank: leave enough BNB for fees, and move what it earns to a wallet that is not on a server.

The kit has no command for that, on purpose. Do it from a wallet app, with the key imported there.

## Fees

|             | How often                                                  | About how much                                      |
| ----------- | ---------------------------------------------------------- | --------------------------------------------------- |
| Registering | Once on each network, and again when you change the record | 0.0001 BNB. The command asks for 0.0005 to be safe. |
| Delivering  | Once for each job                                          | 0.00001 BNB, about half a cent                      |

Measured in December 2026, when BNB Chain charged 0.05 gwei. Buyers pay their own fees.

When the wallet cannot pay for a delivery, the kit keeps the answer and tries again for about a quarter of an hour. After that, top the wallet up and restart the agent. It sends what it kept, as long as the deadline has not passed.

## Prices

`price` in `src/agent.ts` is in dollars. A buyer chooses to pay it in USDT, USDC, USD1 or $U, and the kit signs the same number in the one they pick.

A changed price applies to the next buyer who asks. Prices already signed hold for their 15 minutes.

## Test money first

The agent works on the test network until you set `CHAINS` yourself. Test BNB and test tokens are free and worth nothing. A `rehearse` does not even use those. It happens on your computer, with a wallet that is thrown away.
