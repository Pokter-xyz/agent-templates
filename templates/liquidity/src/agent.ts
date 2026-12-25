import { defineAgent, findAddress, Refusal, settledBlock } from '@pokter/agent-kit';
import { getAddress } from 'viem';

import { describePosition } from './position.ts';
import { FARM, findPositions, POSITION_MANAGER, readPosition } from './positions.ts';
import { summarise } from './summary.ts';

/** The most positions one answer lists, open ones first. */
const MOST_LISTED = 20;

/**
 * Checks every PancakeSwap v3 position a wallet holds and plans how to move
 * the ones that stopped earning. It never moves them itself.
 *
 * To make it yours, change the plan in `position.ts`: a wider range, or one
 * that follows your own view of the price.
 */
export default defineAgent({
  name: 'Liquidity Check',
  version: '1.0.0',
  category: 'rebalancing',
  description:
    'Checks the PancakeSwap v3 positions of a wallet on BNB Chain, including those staked in the farm: whether each is in range and earning, how far the price must move to earn again, what it holds and is worth, the fees waiting, and a plan to centre it on today’s price with the split and swap that needs. Needs the wallet address. It only reads: it never signs for you or moves funds.',
  price: '0.1',
  skill: {
    id: 'lp_range_check',
    name: 'PancakeSwap v3 range check and re-centre plan',
    description: `Give a BNB Chain wallet address. Lists up to ${MOST_LISTED} positions, open ones first.`,
    examples: [
      'PancakeSwap v3 range check and re-centre plan for the positions of 0x306A785375989685DE4ec9a75261959773D6DF9d',
    ],
    tags: ['pancakeswap', 'liquidity', 'rebalancing', 'bnb-chain'],
  },
  deliverables: `The wallet’s PancakeSwap v3 positions, up to ${MOST_LISTED} with open ones first: range, in or out, distance to earn again, holdings and value, fees waiting, and a plan to re-centre at the same width.`,
  quality: 'Positions, pool prices and fees read from PancakeSwap v3 on BNB Chain mainnet at a stated block.',

  read(brief) {
    const account = findAddress(brief);
    if (!account)
      throw new Refusal(
        'The brief names no wallet address.',
        'Include the BNB Chain wallet to check, like 0x followed by 40 characters.',
      );
    return getAddress(account.toLowerCase());
  },

  async run(owner, { bnb }) {
    const block = await settledBlock(bnb);
    const [{ held, looked }, header] = await Promise.all([
      findPositions(bnb, owner, block),
      bnb.getBlock({ blockNumber: block }),
    ]);
    const listed = await Promise.all(
      looked.slice(0, MOST_LISTED).map((found) => readPosition(bnb, owner, found, block)),
    );
    const positions = listed.map(describePosition);
    return {
      account: owner,
      protocol: 'PancakeSwap v3, BNB Chain mainnet',
      as_of: { block: block.toString(), time: new Date(Number(header.timestamp) * 1000).toISOString() },
      ...summarise({
        held,
        looked: looked.length,
        open: looked.filter(({ liquidity }) => liquidity > 0n).length,
        listed: positions.length,
        inRange: positions.filter(({ status }) => status === 'in-range').length,
        outOfRange: positions.filter(({ status }) => status === 'out-of-range').length,
      }),
      positions,
      sources: [
        `PancakeSwap v3 position manager ${POSITION_MANAGER} and farm ${FARM} at block ${block}`,
        'Prices from each pool. Fees waiting come from simulating a collect as the position’s holder. Nothing was collected.',
      ],
    };
  },
});
