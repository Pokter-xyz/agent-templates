import { defineAgent, findAddress, Refusal } from '@pokter/agent-kit';
import { getAddress } from 'viem';

import { readToken, sources } from './token.ts';
import { judge } from './verdict.ts';

const percent = (fraction: number | null | undefined) =>
  fraction == null ? null : Math.round(fraction * 10_000) / 100;

/**
 * Buys and sells a token in practice, inside one read of the chain, and reads
 * what its owner can still do.
 *
 * To make it yours, change what counts as a problem in `verdict.ts`, or add
 * something else worth reading in `token.ts`.
 */
export default defineAgent({
  name: 'Token Check',
  version: '1.0.0',
  category: 'token-safety',
  description:
    'Checks a BNB Chain token before you buy: practises a buy and a sell on PancakeSwap to catch tokens that cannot be sold and to measure the real tax, reads whether the owner gave up control and what they can still do (mint, block wallets, change fees, stop trading), whether the code can be replaced, and how much money is in the pool. Answers Safe, Caution or Avoid with every reason. Needs the token address. The trades are practice: nothing is sent.',
  price: '0.05',
  skill: {
    id: 'token_check',
    name: 'Token safety check before a buy',
    description:
      'Give a BNB Chain token address. Returns Safe, Caution or Avoid with the reasons and what was measured.',
    examples: [
      'Check the BNB Chain token 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 before a buy: is it safe to trade, and why?',
    ],
    tags: ['token-safety', 'honeypot', 'tax', 'bnb-chain'],
  },
  deliverables:
    'Safe, Caution or Avoid with every reason: the tax on a practice buy and sell, whether it can be sold, what the owner can do, whether the code can be replaced, and the money in its pool and how much of that is locked for good.',
  quality: 'Read and practised against BNB Chain mainnet at a stated block. No transaction is sent.',

  read(brief) {
    const token = findAddress(brief);
    if (!token)
      throw new Refusal(
        'The brief names no token address.',
        'Include the token’s contract address, like 0x followed by 40 characters.',
      );
    return getAddress(token.toLowerCase());
  },

  async run(address, { bnb }) {
    const token = await readToken(bnb, address);
    const { verdict, reasons } = judge(token);
    const { trade, owner } = token;
    return {
      token: address,
      name: token.name,
      symbol: token.symbol,
      verdict,
      reasons,
      measured: {
        buy_tax_pct: percent(trade?.buyTax),
        sell_tax_pct: percent(trade?.sellTax),
        cannot_be_sold: trade ? trade.stopped === 'sell failed' : null,
        owner: owner.address,
        owner_gave_up_control: owner.renounced,
        owner_can: token.powers,
        code_can_be_replaced: token.implementation !== null,
        pool_usd: token.poolUsd === null ? null : Math.round(token.poolUsd),
        pool_locked_for_good_pct: percent(token.poolLocked),
        owner_holds_pct: percent(token.ownerHolds),
        burned_pct: percent(token.burned),
      },
      as_of: { block: token.block.toString(), time: token.time.toISOString() },
      sources: sources(token),
      not_checked: [
        'Everyone who holds it. That needs an index of the chain. Only the owner and burn addresses are read here.',
        'Pools on PancakeSwap v3 and other exchanges.',
        'Whether the project behind the token is any good.',
      ],
    };
  },
});
