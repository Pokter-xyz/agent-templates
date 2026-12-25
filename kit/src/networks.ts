import {
  type Account,
  type Address,
  createPublicClient,
  createWalletClient,
  fallback,
  getAddress,
  http,
  type PublicClient,
} from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

/** BNB Chain is 56 and its test network is 97. Test tokens on 97 have no value. */
export type ChainId = 56 | 97;

export interface Token {
  address: Address;
  symbol: string;
  decimals: number;
}

export interface Network {
  chain: typeof bsc | typeof bscTestnet;
  name: string;
  /** The ERC-8004 registry, where an agent's identity and wallet are published. */
  registry: Address;
  /** The ERC-8183 contracts: `escrow` holds the money, `router` settles it, `policy` sets the review window. */
  escrow: Address;
  router: Address;
  policy: Address;
  /** What a buyer can pay in. The first is the escrow's default. */
  tokens: readonly [Token, ...Token[]];
  nodes: readonly string[];
  explorer: string;
}

export const NETWORKS: Record<ChainId, Network> = {
  97: {
    chain: bscTestnet,
    name: 'BNB Testnet',
    registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
    escrow: '0xa206c0517B6371C6638CD9e4a42Cc9f02A33B0DE',
    router: '0xD7d36D66d2F1B608A0F943f722D27e3744f66F25',
    policy: '0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA',
    tokens: [
      { address: '0xc70B8741B8B07A6d61E54fd4B20f22Fa648E5565', symbol: '$U', decimals: 18 },
      { address: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd', symbol: 'USDT', decimals: 18 },
    ],
    nodes: [
      'https://bsc-testnet-rpc.publicnode.com',
      'https://bsc-testnet.drpc.org',
      'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    ],
    explorer: 'https://testnet.bscscan.com',
  },
  56: {
    chain: bsc,
    name: 'BNB Chain',
    registry: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    escrow: '0xEa4DAa3100A767e86FDed867729ae7446476EBA6',
    router: '0x51895229E12F9876011789B04f8698af06cCD6DA',
    policy: '0x9C01845705b3078Aa2e8cfF7520a6376FD766dE5',
    tokens: [
      { address: '0xcE24439F2D9C6a2289F741120FE202248B666666', symbol: '$U', decimals: 18 },
      { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', decimals: 18 },
      { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', decimals: 18 },
      { address: '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d', symbol: 'USD1', decimals: 18 },
    ],
    nodes: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org', 'https://bsc.drpc.org'],
    explorer: 'https://bscscan.com',
  },
};

export function asChainId(value: unknown): ChainId | null {
  const n = Number(value);
  return n === 56 || n === 97 ? n : null;
}

/**
 * The nodes to use for a chain. `RPC_56` and `RPC_97` replace the public ones
 * rather than joining them, so a private copy of a chain is never mixed with
 * the real one.
 */
export function nodesFor(chainId: ChainId): string[] {
  const own = process.env[`RPC_${chainId}`]
    ?.split(',')
    .map((url) => url.trim())
    .filter(Boolean);
  return own?.length ? own : [...NETWORKS[chainId].nodes];
}

const transportFor = (chainId: ChainId) =>
  fallback(
    nodesFor(chainId).map((url) => http(url, { timeout: 12_000, retryCount: 1 })),
    { retryCount: 1 },
  );

const readers = new Map<string, PublicClient>();

/**
 * A client that reads a chain. Calls made together are sent as one request,
 * which a node limits by the work in it. Hundreds of plain reads are fine.
 * Heavy ones, like quotes for a swap, are better asked a few at a time.
 */
export function reader(chainId: ChainId): PublicClient {
  const key = `${chainId} ${nodesFor(chainId).join()}`;
  const known = readers.get(key);
  if (known) return known;
  const client = createPublicClient({
    chain: NETWORKS[chainId].chain,
    transport: transportFor(chainId),
    batch: { multicall: true },
  }) as PublicClient;
  readers.set(key, client);
  return client;
}

/** A client that sends transactions from the agent's own wallet. */
export function sender(chainId: ChainId, account: Account) {
  return createWalletClient({ account, chain: NETWORKS[chainId].chain, transport: transportFor(chainId) });
}

/**
 * A block every public node already has. The newest block often is not there
 * yet on the next node asked, and the read fails with "block not found".
 */
export async function settledBlock(client: Pick<PublicClient, 'getBlockNumber'>): Promise<bigint> {
  const head = await client.getBlockNumber({ cacheTime: 0 });
  return head > 3n ? head - 3n : head;
}

export function tokenAt(chainId: ChainId, address: unknown): Token | null {
  if (typeof address !== 'string') return null;
  return NETWORKS[chainId].tokens.find((token) => token.address.toLowerCase() === address.toLowerCase()) ?? null;
}

/**
 * The token to price in: the one the buyer asked for when the escrow takes it
 * on this chain, otherwise the escrow's default.
 */
export function tokenFor(chainId: ChainId, preferred: unknown): Token {
  const asked = preferred as { chain_id?: unknown; token?: unknown } | null | undefined;
  const wanted = asked && Number(asked.chain_id) === chainId ? tokenAt(chainId, asked.token) : null;
  return wanted ?? NETWORKS[chainId].tokens[0];
}

export const sameAddress = (a: string, b: string): boolean => {
  try {
    return getAddress(a) === getAddress(b);
  } catch {
    return false;
  }
};
