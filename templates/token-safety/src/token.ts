import { settledBlock } from '@pokter/agent-kit';
import { type Address, getAddress, type PublicClient, parseAbi, toFunctionSelector, zeroAddress } from 'viem';

import { practiseTrade, ROUTER, type Trade } from './trade.ts';

const FACTORY: Address = '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73';
export const WRAPPED_BNB: Address = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const BNB_PRICE: Address = '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE';
const BURN: Address = '0x000000000000000000000000000000000000dEaD';
/** Where a standard proxy keeps the address of the code it runs. */
const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

const TOKEN_ABI = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function owner() view returns (address)',
  'function getOwner() view returns (address)',
]);
const FACTORY_ABI = parseAbi(['function getPair(address, address) view returns (address)']);
const POOL_ABI = parseAbi([
  'function getReserves() view returns (uint112, uint112, uint32)',
  'function token0() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);
const PRICE_ABI = parseAbi(['function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)']);

/** What an owner might still be able to do, recognised by the functions in the code. */
const POWERS: Record<string, string[]> = {
  'mint more': ['mint(address,uint256)', 'mint(uint256)', 'mintTo(address,uint256)'],
  'block wallets': [
    'blacklist(address)',
    'addToBlacklist(address)',
    'setBlacklist(address,bool)',
    'blacklistAddress(address,bool)',
    'setBots(address[],bool)',
    'addBots(address[])',
  ],
  'change fees': [
    'setTaxFee(uint256)',
    'setFee(uint256)',
    'setFees(uint256,uint256)',
    'setBuyFee(uint256)',
    'setSellFee(uint256)',
    'updateFees(uint256,uint256)',
    'setTaxes(uint256,uint256)',
  ],
  'stop trading': ['pause()', 'setTradingEnabled(bool)', 'enableTrading(bool)', 'setTrading(bool)'],
  'limit trades': [
    'setMaxTxAmount(uint256)',
    'setMaxTxPercent(uint256)',
    'setMaxWalletSize(uint256)',
    'setMaxWallet(uint256)',
  ],
};

export interface Token {
  address: Address;
  block: bigint;
  time: Date;
  isContract: boolean;
  isWrappedBnb: boolean;
  name: string | null;
  symbol: string | null;
  trade: Trade | null;
  /** `isContract` is null when that could not be read: then the owner is named and not described. */
  owner: { address: Address | null; renounced: boolean; isContract: boolean | null };
  powers: string[];
  /** The code a proxy runs, when the code can be replaced. */
  implementation: Address | null;
  pool: Address | null;
  poolUsd: number | null;
  /** Shares below are from 0 to 1, or null when they could not be read. */
  poolLocked: number | null;
  ownerHolds: number | null;
  burned: number | null;
}

/** Some wallets carry a short pointer to code. That does not make them a contract. */
const isCode = (code: string | undefined) =>
  Boolean(code && code !== '0x' && !code.toLowerCase().startsWith('0xef0100'));

export const powersIn = (code: string): string[] =>
  Object.entries(POWERS)
    .filter(([, functions]) => functions.some((signature) => code.includes(toFunctionSelector(signature).slice(2))))
    .map(([power]) => power);

export async function readToken(bnb: PublicClient, address: Address): Promise<Token> {
  const blockNumber = await settledBlock(bnb);
  const [code, header] = await Promise.all([bnb.getCode({ address, blockNumber }), bnb.getBlock({ blockNumber })]);
  const token: Token = {
    address,
    block: blockNumber,
    time: new Date(Number(header.timestamp) * 1000),
    isContract: isCode(code),
    isWrappedBnb: address === WRAPPED_BNB,
    name: null,
    symbol: null,
    trade: null,
    owner: { address: null, renounced: false, isContract: null },
    powers: [],
    implementation: null,
    pool: null,
    poolUsd: null,
    poolLocked: null,
    ownerHolds: null,
    burned: null,
  };
  if (!token.isContract) return token;

  /* Tokens leave out what they like, so each of these may fail on its own. */
  const read = { address, abi: TOKEN_ABI, blockNumber } as const;
  const maybe = <T>(value: Promise<T>) => value.catch(() => null);
  const [name, symbol, supply, ownerA, ownerB, slot, pair, trade, [, bnbUsd]] = await Promise.all([
    maybe(bnb.readContract({ ...read, functionName: 'name' })),
    maybe(bnb.readContract({ ...read, functionName: 'symbol' })),
    maybe(bnb.readContract({ ...read, functionName: 'totalSupply' })),
    maybe(bnb.readContract({ ...read, functionName: 'owner' })),
    maybe(bnb.readContract({ ...read, functionName: 'getOwner' })),
    bnb.getStorageAt({ address, slot: IMPLEMENTATION_SLOT, blockNumber }),
    bnb.readContract({
      address: FACTORY,
      abi: FACTORY_ABI,
      functionName: 'getPair',
      args: [address, WRAPPED_BNB],
      blockNumber,
    }),
    practiseTrade(bnb, address, blockNumber),
    bnb.readContract({ address: BNB_PRICE, abi: PRICE_ABI, functionName: 'latestRoundData', blockNumber }),
  ]);
  const shareOf = async (holder: Address) => {
    const held = await maybe(bnb.readContract({ ...read, functionName: 'balanceOf', args: [holder] }));
    return supply && held !== null ? Number(held) / Number(supply) : null;
  };

  const implementation = slot && BigInt(slot) !== 0n ? getAddress(`0x${slot.slice(-40)}`) : null;
  const owner = ownerA ?? ownerB;
  const renounced = owner === zeroAddress || owner === BURN;
  const active = owner && !renounced ? owner : null;
  const [logic, ownerCode, ownerHolds, dead, zero, money] = await Promise.all([
    implementation ? bnb.getCode({ address: implementation, blockNumber }) : code,
    active ? maybe(bnb.getCode({ address: active, blockNumber }).then(isCode)) : null,
    active ? shareOf(active) : null,
    shareOf(BURN),
    shareOf(zeroAddress),
    pair === zeroAddress ? null : readPool(bnb, pair, Number(bnbUsd) / 1e8, blockNumber),
  ]);
  return {
    ...token,
    name,
    symbol,
    trade,
    owner: { address: owner, renounced, isContract: ownerCode },
    powers: powersIn(logic ?? ''),
    implementation,
    pool: pair === zeroAddress ? null : pair,
    poolUsd: money?.usd ?? null,
    poolLocked: money?.locked ?? null,
    ownerHolds,
    burned: dead === null && zero === null ? null : (dead ?? 0) + (zero ?? 0),
  };
}

/** The money in the token's pool with BNB, and the share of it nobody can take out. */
async function readPool(bnb: PublicClient, address: Address, bnbUsd: number, blockNumber: bigint) {
  const pool = { address, abi: POOL_ABI, blockNumber } as const;
  const [[reserve0, reserve1], first, shares, dead, zero] = await Promise.all([
    bnb.readContract({ ...pool, functionName: 'getReserves' }),
    bnb.readContract({ ...pool, functionName: 'token0' }),
    bnb.readContract({ ...pool, functionName: 'totalSupply' }),
    bnb.readContract({ ...pool, functionName: 'balanceOf', args: [BURN] }),
    bnb.readContract({ ...pool, functionName: 'balanceOf', args: [zeroAddress] }),
  ]);
  const bnbSide = first === WRAPPED_BNB ? reserve0 : reserve1;
  return {
    usd: 2 * (Number(bnbSide) / 1e18) * bnbUsd,
    locked: shares > 0n ? Number(dead + zero) / Number(shares) : null,
  };
}

export function sources({ block, implementation, pool, isContract }: Token): string[] {
  if (!isContract) return [`The code at this address at block ${block}`];
  return [
    `A practice buy and sell of 0.01 BNB through PancakeSwap v2 router ${ROUTER} at block ${block}. Nothing was sent`,
    `The token’s contract${implementation ? `, and the code it runs at ${implementation},` : ''} at block ${block}`,
    pool
      ? `PancakeSwap v2 pool ${pool}, valued with Chainlink’s BNB price`
      : 'PancakeSwap v2 has no pool of this token with BNB',
  ];
}
