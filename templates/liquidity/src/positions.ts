import { type Address, erc20Abi, type PublicClient, parseAbi } from 'viem';

import type { Position } from './position.ts';

export const POSITION_MANAGER: Address = '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364';
export const FARM: Address = '0x556B9306565093C855AEA9AE92A594704c2Cd59e';
const FACTORY: Address = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865';

/**
 * How many positions are looked through for open ones, in the wallet and
 * again in the farm. An emptied position usually stays in the wallet, so an
 * active provider holds far more closed ones than open.
 */
const MOST_LOOKED_AT = 500;
const EVERYTHING = 2n ** 128n - 1n;

const NFT_ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function tokenOfOwnerByIndex(address, uint256) view returns (uint256)',
]);
const MANAGER_ABI = parseAbi([
  'function positions(uint256) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) returns (uint256 amount0, uint256 amount1)',
]);
const FACTORY_ABI = parseAbi(['function getPool(address, address, uint24) view returns (address)']);
const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint32, bool)',
]);

export interface Found {
  id: bigint;
  staked: boolean;
  token0: Address;
  token1: Address;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  owed: bigint;
}

/** The newest positions a holder lists for this owner, and how many there are in all. */
async function listed(bnb: PublicClient, holder: Address, owner: Address, blockNumber: bigint) {
  const nft = { address: holder, abi: NFT_ABI, blockNumber } as const;
  const held = Number(await bnb.readContract({ ...nft, functionName: 'balanceOf', args: [owner] }));
  const looked = Math.min(held, MOST_LOOKED_AT);
  const ids = await Promise.all(
    Array.from({ length: looked }, (_, index) =>
      bnb.readContract({ ...nft, functionName: 'tokenOfOwnerByIndex', args: [owner, BigInt(held - looked + index)] }),
    ),
  );
  return { held, ids };
}

/**
 * A wallet's positions, open ones first and the newest of each first. It
 * fails when the chain cannot be read, so a wallet that was not read is
 * never reported as an empty one.
 */
export async function findPositions(
  bnb: PublicClient,
  owner: Address,
  blockNumber: bigint,
): Promise<{ held: number; looked: Found[] }> {
  const [wallet, farm] = await Promise.all([
    listed(bnb, POSITION_MANAGER, owner, blockNumber),
    listed(bnb, FARM, owner, blockNumber),
  ]);
  const ids = [...wallet.ids.map((id) => ({ id, staked: false })), ...farm.ids.map((id) => ({ id, staked: true }))];
  const looked = await Promise.all(
    ids.map(async ({ id, staked }): Promise<Found> => {
      const [, , token0, token1, fee, tickLower, tickUpper, liquidity, , , owed0, owed1] = await bnb.readContract({
        address: POSITION_MANAGER,
        abi: MANAGER_ABI,
        functionName: 'positions',
        args: [id],
        blockNumber,
      });
      return { id, staked, token0, token1, fee, tickLower, tickUpper, liquidity, owed: owed0 + owed1 };
    }),
  );
  looked.sort((a, b) => Number(b.liquidity > 0n) - Number(a.liquidity > 0n) || (a.id < b.id ? 1 : -1));
  return { held: wallet.held + farm.held, looked };
}

/** Everything needed to describe one position, at one block. */
export async function readPosition(
  bnb: PublicClient,
  owner: Address,
  found: Found,
  blockNumber: bigint,
): Promise<Position> {
  const { id, staked, token0, token1, fee, tickLower, tickUpper, liquidity, owed } = found;
  const pool = await bnb.readContract({
    address: FACTORY,
    abi: FACTORY_ABI,
    functionName: 'getPool',
    args: [token0, token1, fee],
    blockNumber,
  });
  const token = async (address: Address) => {
    const [symbol, decimals] = await Promise.all([
      bnb.readContract({ address, abi: erc20Abi, functionName: 'symbol' }).catch(() => address.slice(0, 8)),
      bnb.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return { symbol, decimals };
  };
  const [[root, tick], first, second, waiting] = await Promise.all([
    bnb.readContract({ address: pool, abi: POOL_ABI, functionName: 'slot0', blockNumber }),
    token(token0),
    token(token1),
    liquidity > 0n || owed > 0n ? feesWaiting(bnb, id, staked ? FARM : owner, blockNumber) : { raw0: 0, raw1: 0 },
  ]);
  return {
    id: id.toString(),
    staked,
    token0: first,
    token1: second,
    fee,
    tickLower,
    tickUpper,
    liquidity: Number(liquidity),
    tick,
    /* Pools store the square root of the price, multiplied by 2^96. */
    root: Number(root) / 2 ** 96,
    fees: waiting,
  };
}

/** Fees waiting, found by simulating a collect as whoever holds the position. Null when that fails. */
async function feesWaiting(bnb: PublicClient, tokenId: bigint, holder: Address, blockNumber: bigint) {
  return bnb
    .simulateContract({
      account: holder,
      address: POSITION_MANAGER,
      abi: MANAGER_ABI,
      functionName: 'collect',
      args: [{ tokenId, recipient: holder, amount0Max: EVERYTHING, amount1Max: EVERYTHING }],
      blockNumber,
    })
    .then(({ result: [raw0, raw1] }) => ({ raw0: Number(raw0), raw1: Number(raw1) }))
    .catch(() => null);
}
