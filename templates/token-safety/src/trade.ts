import {
  type Address,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  type PublicClient,
  parseAbi,
  parseEther,
  toHex,
} from 'viem';

import { PROBE_CODE } from './probe-code.ts';

export const ROUTER: Address = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
/** Addresses nobody owns. They exist only inside the read below. */
const PROBE: Address = '0x0000000000000000000000000000000000007070';
const BUYER: Address = '0x0000000000000000000000000000000000007071';
const PROBE_ABI = parseAbi([
  'function probe(address router, address token) payable returns (uint256 buyExpected, uint256 buyReceived, uint256 sellExpected, uint256 sellReceived, uint8 stage)',
]);

/** Where a practice trade stopped, in the order the contract numbers them. */
const STAGES = [
  'done',
  'no pool',
  'buy failed',
  'nothing received',
  'approve failed',
  'no sell price',
  'sell failed',
] as const;

export interface Trade {
  stopped: (typeof STAGES)[number];
  /** The share taken on the way in and out, from 0 to 1. Null when that leg did not happen. */
  buyTax: number | null;
  sellTax: number | null;
}

const taken = (expected: bigint, received: bigint) =>
  expected > 0n ? Math.max(0, 1 - Number(received) / Number(expected)) : null;

/**
 * Buy 0.01 BNB of a token and sell it all back, inside one `eth_call`. The
 * node pretends that the probe's code and the buyer's BNB are there, answers,
 * and forgets. Null when the node could not do it.
 */
export async function practiseTrade(bnb: PublicClient, token: Address, block: bigint): Promise<Trade | null> {
  const call = {
    from: BUYER,
    to: PROBE,
    data: encodeFunctionData({ abi: PROBE_ABI, functionName: 'probe', args: [ROUTER, token] }),
    value: toHex(parseEther('0.01')),
    gas: toHex(8_000_000),
  };
  const pretend = { [PROBE]: { code: PROBE_CODE as Hex }, [BUYER]: { balance: toHex(parseEther('10')) } };
  try {
    const data = await bnb.request({ method: 'eth_call', params: [call, toHex(block), pretend] });
    const [buyExpected, buyReceived, sellExpected, sellReceived, stage] = decodeFunctionResult({
      abi: PROBE_ABI,
      functionName: 'probe',
      data,
    });
    const stopped = STAGES[stage];
    if (!stopped) return null;
    return {
      stopped,
      buyTax: ['no pool', 'buy failed'].includes(stopped) ? null : taken(buyExpected, buyReceived),
      sellTax: stopped === 'done' ? taken(sellExpected, sellReceived) : null,
    };
  } catch {
    return null;
  }
}
