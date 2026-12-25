import { defineAgent, Refusal } from '@pokter/agent-kit';

import { deepestPool, weekOfPrices } from './market.ts';
import { ASSETS, dailyMovement, gridPlan, readRequest } from './plan.ts';

/**
 * Plans a grid and shows its working. It never trades.
 *
 * To make it yours, add an asset in `market.ts`, or change how the range and
 * the steps are chosen in `plan.ts`.
 */
export default defineAgent({
  name: 'Grid Planner',
  version: '1.0.0',
  category: 'grid-trading',
  description:
    'Plans a grid for BNB, ETH, BTC or CAKE against USDT on BNB Chain: a range sized from a week of real price movement (or the range you give), steps wide enough to cover the pool’s fee twice, the order at each level, the swap that sets it up, what each round trip earns after fees, and what you hold if the price leaves the range. Needs the asset and a budget. It is a plan: it never signs or trades.',
  price: '0.1',
  skill: {
    id: 'grid_plan',
    name: 'Grid plan from live price and movement',
    description:
      'Give an asset (BNB, ETH, BTC or CAKE) and a budget in USDT. Add a range (“600-800” or “±10%”), a number of grids and how many days, if you have them in mind.',
    examples: [
      'Grid plan for BNB with 1000 USDT',
      'ETH grid, 500 USDT, ±8%, 12 grids',
      'BTC grid with 2000 USDT for 14 days',
    ],
    tags: ['grid', 'pancakeswap', 'volatility', 'bnb-chain'],
  },
  deliverables:
    'A grid plan: the range and why, every level with its order, the swap that sets it up, the profit of a round trip after fees, and what you hold if the price leaves the range.',
  quality:
    'Price from the deepest PancakeSwap v3 pool and a week of Chainlink prices on BNB Chain mainnet, at a stated block.',

  read(brief) {
    const request = readRequest(brief);
    if (!request)
      throw new Refusal(
        'The brief names no asset and budget.',
        `Say which asset (${ASSETS.join(', ')}) and how many USDT, like “Grid plan for BNB with 1000 USDT”.`,
      );
    return request;
  },

  async run(request, { bnb }) {
    const { asset } = request;
    const { block, time, ...pool } = await deepestPool(bnb, asset);
    const week = await weekOfPrices(bnb, asset, block);
    const movement = dailyMovement(week.prices);
    return {
      ...gridPlan({ request, price: pool.price, fee: pool.fee / 1_000_000, movement }),
      movement:
        movement === null
          ? null
          : {
              daily_pct: Math.round(movement * 10_000) / 100,
              prices: week.prices.length,
              over: 'the last 7 days, hourly',
            },
      reference_price: {
        chainlink_usd: Number(week.latest.toPrecision(6)),
        pool_against_chainlink_pct: Math.round((pool.price / week.latest - 1) * 10_000) / 100,
      },
      as_of: { block: block.toString(), time: time.toISOString() },
      sources: [
        `PancakeSwap v3 ${asset}/USDT ${pool.fee / 10_000}% pool ${pool.address}, the deepest, at block ${block}`,
        `Chainlink ${asset}/USD feed ${week.feed}, ${week.prices.length} hourly prices`,
      ],
      assumptions: [
        'Movement is last week’s. The range is where the price might stay, not a forecast.',
        'Each fill is a swap in the same pool and pays its fee. Gas, and slippage on small orders, are not included.',
      ],
    };
  },
});
