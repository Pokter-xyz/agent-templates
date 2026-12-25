import { settledBlock } from '@pokter/agent-kit';
import { type Address, encodeFunctionData, type PublicClient, parseAbi } from 'viem';

export const VENUS_COMPTROLLER: Address = '0xfD36E2c2a6789Db23113685031d7F16329158384';

const COMPTROLLER_ABI = parseAbi([
  'function oracle() view returns (address)',
  'function getAssetsIn(address) view returns (address[])',
  'function getAccountLiquidity(address) view returns (uint256, uint256, uint256)',
  'function markets(address) view returns (bool, uint256, bool)',
]);
const MARKET_ABI = parseAbi([
  'function symbol() view returns (string)',
  'function getAccountSnapshot(address) view returns (uint256, uint256, uint256, uint256)',
]);
const ORACLE_ABI = parseAbi(['function getUnderlyingPrice(address) view returns (uint256)']);
const ONE = 10n ** 18n;

export interface Position {
  account: Address;
  block: bigint;
  time: Date;
  /** Below 1 the loan can be liquidated. Null when nothing is owed. */
  healthFactor: number | null;
  /** Venus's own answer to "can this be liquidated now". */
  liquidatable: boolean;
  /** Dollars supplied per asset, and the share of it that counts against liquidation. */
  collateral: Record<string, { usd: number; threshold: number }>;
  /** Dollars owed per asset. */
  debt: Record<string, number>;
}

/**
 * The health factor from Venus's own books. Venus reports how much more an
 * account could borrow, or how far short it is, after weighing collateral and
 * pricing everything with its own oracle. So:
 *
 *   weighted collateral = debt + spare - shortfall
 *   health factor       = weighted collateral / debt
 *
 * which drops below 1 exactly when Venus allows liquidation.
 */
export function healthFactor(debt: bigint, spare: bigint, shortfall: bigint): number | null {
  return debt > 0n ? Number(((debt + spare - shortfall) * 1_000_000n) / debt) / 1_000_000 : null;
}

const dollars = (raw: bigint) => Number((raw * 100n) / ONE) / 100;

/** Everything a wallet supplies and owes on Venus, with every figure read at the same block. */
export async function readPosition(bnb: PublicClient, account: Address): Promise<Position> {
  const blockNumber = await settledBlock(bnb);
  const venus = { address: VENUS_COMPTROLLER, abi: COMPTROLLER_ABI, blockNumber } as const;
  const [block, oracle, markets, [error, spare, shortfall]] = await Promise.all([
    bnb.getBlock({ blockNumber }),
    bnb.readContract({ ...venus, functionName: 'oracle' }),
    bnb.readContract({ ...venus, functionName: 'getAssetsIn', args: [account] }),
    bnb.readContract({ ...venus, functionName: 'getAccountLiquidity', args: [account] }),
  ]);
  if (error !== 0n) throw new Error(`Venus answered with error ${error} for this account`);

  const legs = await Promise.all(
    markets.map(async (market) => {
      const [[, shares, owed, rate], price, limits, symbol] = await Promise.all([
        bnb.readContract({
          address: market,
          abi: MARKET_ABI,
          functionName: 'getAccountSnapshot',
          args: [account],
          blockNumber,
        }),
        bnb.readContract({
          address: oracle,
          abi: ORACLE_ABI,
          functionName: 'getUnderlyingPrice',
          args: [market],
          blockNumber,
        }),
        /* Read as raw words: only two of them matter, and Venus has added more over time. */
        bnb.call({
          to: VENUS_COMPTROLLER,
          data: encodeFunctionData({ abi: COMPTROLLER_ABI, functionName: 'markets', args: [market] }),
          blockNumber,
        }),
        bnb.readContract({ address: market, abi: MARKET_ABI, functionName: 'symbol', blockNumber }),
      ]);
      const words = limits.data?.slice(2).match(/.{64}/g) ?? [];
      const word = (index: number) => BigInt(`0x${words[index] ?? 0}`);
      return {
        /* Venus calls its BNB market vBNB. The asset itself is BNB. */
        asset: symbol.replace(/^v/, ''),
        supplied: (((shares * rate) / ONE) * price) / ONE,
        owed: (owed * price) / ONE,
        /* The fourth word is the liquidation threshold. Markets without one use the borrowing limit. */
        threshold: Number(word(3) || word(1)) / 1e18,
      };
    }),
  );

  const position: Position = {
    account,
    block: blockNumber,
    time: new Date(Number(block.timestamp) * 1000),
    healthFactor: healthFactor(
      legs.reduce((sum, leg) => sum + leg.owed, 0n),
      spare,
      shortfall,
    ),
    liquidatable: shortfall > 0n,
    collateral: {},
    debt: {},
  };
  for (const { asset, supplied, owed, threshold } of legs) {
    /* Less than a cent is dust, and only clutters the answer. */
    if (dollars(supplied) > 0) position.collateral[asset] = { usd: dollars(supplied), threshold };
    if (dollars(owed) > 0) position.debt[asset] = dollars(owed);
  }
  return position;
}
