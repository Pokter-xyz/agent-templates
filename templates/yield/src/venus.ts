import { settledBlock } from '@pokter/agent-kit';
import { type Address, type PublicClient, parseAbi } from 'viem';

import { apyFrom, STABLES, type Stable } from './answer.ts';

const COMPTROLLER: Address = '0xfD36E2c2a6789Db23113685031d7F16329158384';
const VENUS_BNB: Address = '0xA07c5b74C9B40447a954e1466938b865b6BBea36';
const QUOTER: Address = '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997';

const COMPTROLLER_ABI = parseAbi([
  'function getAllMarkets() view returns (address[])',
  'function supplyCaps(address) view returns (uint256)',
  'function oracle() view returns (address)',
]);
const MARKET_ABI = parseAbi([
  'function symbol() view returns (string)',
  'function underlying() view returns (address)',
  'function supplyRatePerBlock() view returns (uint256)',
  'function interestRateModel() view returns (address)',
  'function getCash() view returns (uint256)',
  'function totalBorrows() view returns (uint256)',
  'function totalReserves() view returns (uint256)',
  'function reserveFactorMantissa() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function exchangeRateStored() view returns (uint256)',
]);
const MODEL_ABI = parseAbi([
  'function getSupplyRate(uint256 cash, uint256 borrows, uint256 reserves, uint256 reserveFactor) view returns (uint256)',
]);
const ORACLE_ABI = parseAbi(['function getUnderlyingPrice(address) view returns (uint256)']);
const QUOTER_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
]);
/** Swap fees worth asking about for stablecoins: 0.01% and 0.05%. */
const POOL_FEES = [100, 500];

export interface Market {
  address: Address;
  asset: Stable;
  token: Address;
  ratePerBlock: bigint;
  model: Address;
  cash: bigint;
  borrows: bigint;
  reserves: bigint;
  reserveFactor: bigint;
  supplied: bigint;
  /** The most Venus lets this market hold. Zero means no limit. */
  cap: bigint;
  priceUsd: number;
}

/** Every stablecoin market on Venus Core Pool, all read at the same block. */
export async function readMarkets(bnb: PublicClient): Promise<{ block: bigint; time: Date; markets: Market[] }> {
  const blockNumber = await settledBlock(bnb);
  const venus = { address: COMPTROLLER, abi: COMPTROLLER_ABI, blockNumber } as const;
  const [header, all, oracle] = await Promise.all([
    bnb.getBlock({ blockNumber }),
    bnb.readContract({ ...venus, functionName: 'getAllMarkets' }),
    bnb.readContract({ ...venus, functionName: 'oracle' }),
  ]);
  const named = await Promise.all(
    all.map(async (address) => {
      const symbol = await bnb.readContract({ address, abi: MARKET_ABI, functionName: 'symbol', blockNumber });
      return {
        address,
        asset: STABLES.find((stable) => stable.toUpperCase() === symbol.replace(/^v/, '').toUpperCase()),
      };
    }),
  );
  const markets = await Promise.all(
    named.flatMap(({ address, asset }) => {
      if (!asset) return [];
      const market = { address, abi: MARKET_ABI, blockNumber } as const;
      return [
        Promise.all([
          bnb.readContract({ ...market, functionName: 'underlying' }),
          bnb.readContract({ ...market, functionName: 'supplyRatePerBlock' }),
          bnb.readContract({ ...market, functionName: 'interestRateModel' }),
          bnb.readContract({ ...market, functionName: 'getCash' }),
          bnb.readContract({ ...market, functionName: 'totalBorrows' }),
          bnb.readContract({ ...market, functionName: 'totalReserves' }),
          bnb.readContract({ ...market, functionName: 'reserveFactorMantissa' }),
          bnb.readContract({ ...market, functionName: 'totalSupply' }),
          bnb.readContract({ ...market, functionName: 'exchangeRateStored' }),
          bnb.readContract({ ...venus, functionName: 'supplyCaps', args: [address] }),
          bnb.readContract({
            address: oracle,
            abi: ORACLE_ABI,
            functionName: 'getUnderlyingPrice',
            args: [address],
            blockNumber,
          }),
        ]).then(
          ([token, ratePerBlock, model, cash, borrows, reserves, reserveFactor, shares, rate, cap, price]): Market => ({
            address,
            asset,
            token,
            ratePerBlock,
            model,
            cash,
            borrows,
            reserves,
            reserveFactor,
            supplied: (shares * rate) / 10n ** 18n,
            cap,
            /* Every stablecoin listed here has 18 decimals on BNB Chain, so this is dollars. */
            priceUsd: Number(price) / 1e18,
          }),
        ),
      ];
    }),
  );
  return { block: blockNumber, time: new Date(Number(header.timestamp) * 1000), markets };
}

export async function bnbPrice(bnb: PublicClient, blockNumber: bigint): Promise<number> {
  const oracle = await bnb.readContract({
    address: COMPTROLLER,
    abi: COMPTROLLER_ABI,
    functionName: 'oracle',
    blockNumber,
  });
  const price = await bnb.readContract({
    address: oracle,
    abi: ORACLE_ABI,
    functionName: 'getUnderlyingPrice',
    args: [VENUS_BNB],
    blockNumber,
  });
  return Number(price) / 1e18;
}

/**
 * The yearly rate once this deposit is in. More supply means each dollar
 * earns less, which matters at size, so Venus's own rate model is asked.
 */
export async function supplyApyAfter(bnb: PublicClient, market: Market, deposit: bigint, blockNumber: bigint) {
  const { model, cash, borrows, reserves, reserveFactor, ratePerBlock } = market;
  try {
    const rate = await bnb.readContract({
      address: model,
      abi: MODEL_ABI,
      functionName: 'getSupplyRate',
      args: [cash + deposit, borrows, reserves, reserveFactor],
      blockNumber,
    });
    return { apyPct: apyFrom(rate), method: 'Venus’s own rate model, with this deposit added' };
  } catch {
    const pool = cash + borrows - reserves;
    const diluted = pool > 0n ? (ratePerBlock * pool) / (pool + deposit) : ratePerBlock;
    return {
      apyPct: apyFrom(diluted),
      method: 'Approximate: today’s rate shared with this deposit. The real rate is a little lower.',
    };
  }
}

/** The best PancakeSwap v3 price for a swap, or null when there is no pool. */
export async function quoteSwap(
  bnb: PublicClient,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
  blockNumber: bigint,
) {
  const quotes = await Promise.all(
    POOL_FEES.map((fee) =>
      bnb
        .simulateContract({
          address: QUOTER,
          abi: QUOTER_ABI,
          functionName: 'quoteExactInputSingle',
          args: [{ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n }],
          blockNumber,
        })
        .then(({ result: [out, , , gas] }) => ({ out, gas, fee }))
        .catch(() => null),
    ),
  );
  return quotes.reduce((best, quote) => (quote && (!best || quote.out > best.out) ? quote : best), null);
}
