import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Address, formatEther, type Hex, type LocalAccount, parseAbi, parseEventLogs } from 'viem';

import { registrationFile } from './card.ts';
import type { Agent } from './define.ts';
import { type ChainId, NETWORKS, reader, sameAddress, sender } from './networks.ts';
import { canonicalJson } from './quote.ts';

export const REGISTRY_ABI = parseAbi([
  'function register(string agentURI) returns (uint256)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function tokenURI(uint256 agentId) view returns (string)',
  'function ownerOf(uint256 agentId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function getAgentWallet(uint256 agentId) view returns (address)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
]);

/** Enough for both transactions, with room to spare. */
const GAS_NEEDED = 500_000_000_000_000n;
const URI_PREFIX = 'data:application/json;base64,';

export const agentUri = (file: unknown): string => URI_PREFIX + Buffer.from(canonicalJson(file)).toString('base64');

export type Registration =
  | { state: 'needs-gas'; wallet: Address; has: string; needs: string }
  | { state: 'registered' | 'updated' | 'unchanged'; agentId: string; transactions: Hex[] };

const identityFile = (folder: string, chainId: ChainId) => join(folder, `identity-${chainId}.json`);

/** The identity this agent was given on a chain, if it has one. */
export function savedIdentity(folder: string, chainId: ChainId): string | null {
  const file = identityFile(folder, chainId);
  if (!existsSync(file)) return null;
  return (JSON.parse(readFileSync(file, 'utf8')) as { agentId?: string }).agentId ?? null;
}

/** A template's own name says nothing about your agent, and a registry full of copies helps nobody. */
export function ownName(agent: Agent, folder = '.'): void {
  const { startedFrom } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    startedFrom?: { name?: string };
  };
  if (startedFrom?.name === agent.name)
    throw new Error(
      `Give your agent its own name first. In src/agent.ts it is still called “${agent.name}”, like the template.`,
    );
}

/**
 * Give the agent its public identity, or bring an existing one up to date.
 *
 * Two transactions: one creates the identity, the next writes its own number
 * into its record. The number is saved between them, so running this again
 * after a failure finishes the job instead of creating a second identity.
 */
export async function register(input: {
  agent: Agent;
  account: LocalAccount;
  chainId: ChainId;
  publicUrl: string;
  dataFolder: string;
  image?: string;
  /** An identity this wallet already owns, when the saved number was lost. */
  agentId?: string;
  log?: (line: string) => void;
}): Promise<Registration> {
  const { agent, account, chainId, publicUrl, dataFolder, image, log = () => {} } = input;
  const { registry, name } = NETWORKS[chainId];
  const read = reader(chainId);
  const wallet = sender(chainId, account);
  const file = (agentId?: bigint) => agentUri(registrationFile({ agent, publicUrl, chainId, image, agentId }));
  const transactions: Hex[] = [];
  const keep = (agentId: string) => {
    mkdirSync(dataFolder, { recursive: true });
    writeFileSync(
      identityFile(dataFolder, chainId),
      `${JSON.stringify({ agentId, wallet: account.address }, null, 2)}\n`,
    );
  };
  const enoughGas = async (): Promise<Extract<Registration, { state: 'needs-gas' }> | null> => {
    const has = await read.getBalance({ address: account.address });
    if (has >= GAS_NEEDED) return null;
    return { state: 'needs-gas', wallet: account.address, has: formatEther(has), needs: formatEther(GAS_NEEDED) };
  };

  let id = input.agentId ?? savedIdentity(dataFolder, chainId);
  if (id !== null) {
    const owner = await read.readContract({
      address: registry,
      abi: REGISTRY_ABI,
      functionName: 'ownerOf',
      args: [BigInt(id)],
    });
    if (!sameAddress(owner, account.address))
      throw new Error(`Agent ${id} on ${name} belongs to ${owner}, not to this wallet.`);
    keep(id);
  } else {
    const owned = await read.readContract({
      address: registry,
      abi: REGISTRY_ABI,
      functionName: 'balanceOf',
      args: [account.address],
    });
    if (owned > 0n)
      throw new Error(
        `This wallet already has an identity on ${name}, but its number is not saved here. Find it on ${NETWORKS[chainId].explorer}/address/${account.address} and run this again with --id NUMBER.`,
      );
    const short = await enoughGas();
    if (short) return short;
    log(`Creating the identity on ${name}…`);
    const hash = await wallet.writeContract({
      address: registry,
      abi: REGISTRY_ABI,
      functionName: 'register',
      args: [file()],
    });
    transactions.push(hash);
    const receipt = await read.waitForTransactionReceipt({ hash });
    const [minted] = parseEventLogs({ abi: REGISTRY_ABI, eventName: 'Registered', logs: receipt.logs });
    if (receipt.status !== 'success' || !minted)
      throw new Error(`The identity was not created. See transaction ${hash}.`);
    id = minted.args.agentId.toString();
    keep(id);
    log(`Agent ${id} exists. Writing its record…`);
  }

  const agentId = BigInt(id);
  const wanted = file(agentId);
  const current = await read.readContract({
    address: registry,
    abi: REGISTRY_ABI,
    functionName: 'tokenURI',
    args: [agentId],
  });
  if (current === wanted) return { state: 'unchanged', agentId: id, transactions };
  if (!transactions.length) {
    const short = await enoughGas();
    if (short) return short;
  }
  const hash = await wallet.writeContract({
    address: registry,
    abi: REGISTRY_ABI,
    functionName: 'setAgentURI',
    args: [agentId, wanted],
  });
  transactions.push(hash);
  const receipt = await read.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success')
    throw new Error(`The record was not written. See transaction ${hash}. Run this again to finish.`);
  return { state: transactions.length > 1 ? 'registered' : 'updated', agentId: id, transactions };
}
