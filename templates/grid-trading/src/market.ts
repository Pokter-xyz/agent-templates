import { settledBlock } from '@pokter/agent-kit';
import { type Address, type PublicClient, parseAbi, zeroAddress } from 'viem';

import type { Asset, Price } from './plan.ts';

const USDT: Address = '0x55d398326f99059fF775485246999027B3197955';
const TOKENS: Record<Asset, Address> = {
  BNB: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  ETH: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  BTC: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c',
  CAKE: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
};
/** Chainlink keeps every past price readable, so a week of history needs no paid node. */
const FEEDS: Record<Asset, Address> = {
  BNB: '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE',
  ETH: '0x9ef1B8c0E4F7dc8bF5719Ea496883DC6401d5b2e',
  BTC: '0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf',
  CAKE: '0xB6064eD41d4f67e353768aA239cA86f4F73665a1',
};
const FACTORY: Address = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865';
const FACTORY_ABI = parseAbi(['function getPool(address, address, uint24) view returns (address)']);
const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint32, bool)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
]);
const FEED_ABI = parseAbi([
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)',
  'function getRoundData(uint80) view returns (uint80, int256, uint256, uint256, uint80)',
  'function decimals() view returns (uint8)',
]);
/** Swap fees PancakeSwap offers for these pairs: 0.01%, 0.05% and 0.25%. */
const POOL_FEES = [100, 500, 2_500];
const HOURS = 168;

/** The deepest pool for the pair. Its price is what a grid would really trade at. */
export async function deepestPool(bnb: PublicClient, asset: Asset) {
  const blockNumber = await settledBlock(bnb);
  const [header, ...pools] = await Promise.all([
    bnb.getBlock({ blockNumber }),
    ...POOL_FEES.map(async (fee) => {
      const address = await bnb.readContract({
        address: FACTORY,
        abi: FACTORY_ABI,
        functionName: 'getPool',
        args: [TOKENS[asset], USDT, fee],
        blockNumber,
      });
      if (address === zeroAddress) return null;
      const pool = { address, abi: POOL_ABI, blockNumber } as const;
      const [[root], depth, first] = await Promise.all([
        bnb.readContract({ ...pool, functionName: 'slot0' }),
        bnb.readContract({ ...pool, functionName: 'liquidity' }),
        bnb.readContract({ ...pool, functionName: 'token0' }),
      ]);
      /* The pool stores the square root of its price. Both tokens have 18 decimals. */
      const ratio = (Number(root) / 2 ** 96) ** 2;
      return { address, fee, depth, price: first.toLowerCase() === USDT.toLowerCase() ? 1 / ratio : ratio };
    }),
  ]);
  const deepest = pools.reduce((best, pool) => (pool && (!best || pool.depth > best.depth) ? pool : best), null);
  if (!deepest) throw new Error(`PancakeSwap v3 has no ${asset}/USDT pool`);
  return { ...deepest, block: blockNumber, time: new Date(Number(header.timestamp) * 1000) };
}

/**
 * About one Chainlink price an hour for a week. The feed numbers its prices
 * and updates at a steady pace, so the pace says how many numbers to step
 * back for an hour.
 */
export async function weekOfPrices(
  bnb: PublicClient,
  asset: Asset,
  blockNumber: bigint,
): Promise<{ feed: Address; latest: number; prices: Price[] }> {
  const feed = FEEDS[asset];
  const read = { address: feed, abi: FEED_ABI, blockNumber } as const;
  const [[id, answer, , updated], decimals] = await Promise.all([
    bnb.readContract({ ...read, functionName: 'latestRoundData' }),
    bnb.readContract({ ...read, functionName: 'decimals' }),
  ]);
  const at = (round: bigint) =>
    bnb.readContract({ ...read, functionName: 'getRoundData', args: [round] }).catch(() => null);
  /* The top bits of a price's number say which version of the feed wrote it, and the rest count up from one. */
  const first = (id >> 64n) << 64n;
  const count = id - first;
  const earlier = count > 300n ? await at(id - 300n) : null;
  const secondsEach = earlier && updated > earlier[3] ? Number(updated - earlier[3]) / 300 : 60;
  const hour = BigInt(Math.max(1, Math.round(3_600 / secondsEach)));
  const wanted = Array.from({ length: HOURS }, (_, index) => id - BigInt(index) * hour).filter(
    (round) => round > first,
  );
  const rounds = await Promise.all(wanted.map(at));
  const scale = 10 ** decimals;
  return {
    feed,
    latest: Number(answer) / scale,
    prices: rounds.flatMap((round) =>
      round && round[1] > 0n && round[3] > 0n ? [{ time: Number(round[3]), price: Number(round[1]) / scale }] : [],
    ),
  };
}
