import { type Address, type Hex, parseAbi, parseUnits } from 'viem';

import { type Agent, Refusal } from './define.ts';
import { type ChainId, NETWORKS, reader, sameAddress, tokenAt } from './networks.ts';
import { hashOf, signedBy } from './quote.ts';

export const ESCROW_ABI = parseAbi([
  'struct Job { uint256 id; address client; address provider; address evaluator; string description; uint256 budget; uint256 expiredAt; uint8 status; address hook; uint256 submittedAt; bytes32 deliverable; }',
  'function getJob(uint256 jobId) view returns (Job)',
  'function jobPaymentToken(uint256 jobId) view returns (address)',
  'function submit(uint256 jobId, bytes32 deliverable, bytes optParams)',
  'error InvalidJob()',
]);
const POLICY_ABI = parseAbi(['function disputeWindow() view returns (uint64)']);

export const STATUSES = ['OPEN', 'FUNDED', 'SUBMITTED', 'COMPLETED', 'REJECTED', 'EXPIRED'] as const;
export type Status = (typeof STATUSES)[number];

/** Stop this long before the last moment, so a delivery is never sent too late to count. */
const MARGIN_SECONDS = 120;

export interface Job {
  id: string;
  buyer: Address;
  provider: Address;
  /** Who decides whether the delivery is accepted, and the contract told of each step. Both should be the router. */
  evaluator: Address;
  hook: Address;
  description: string;
  budget: bigint;
  token: Address;
  status: Status;
  /** The committed hash, or zero before a delivery. */
  deliverable: Hex;
  /** Unix seconds. After this the buyer can take the money back. */
  deadline: number;
  /** Unix seconds. A delivery after this is refused by the escrow. */
  deliverBy: number;
}

/** The escrow has no job with this number. A node that is a little behind says so too, just after one is made. */
export class NoSuchJob extends Error {}

/** A job as the escrow holds it. Everything here is read from the chain, never from the caller. */
export async function readJob(chainId: ChainId, id: string): Promise<Job> {
  const network = NETWORKS[chainId];
  const client = reader(chainId);
  const args = [BigInt(id)] as const;
  const [job, token, window] = await Promise.all([
    client.readContract({ address: network.escrow, abi: ESCROW_ABI, functionName: 'getJob', args }),
    client.readContract({ address: network.escrow, abi: ESCROW_ABI, functionName: 'jobPaymentToken', args }),
    client.readContract({ address: network.policy, abi: POLICY_ABI, functionName: 'disputeWindow' }),
  ]).catch((error: Error) => {
    if (error.message.includes('InvalidJob()')) throw new NoSuchJob(`There is no job ${id} on ${network.name}.`);
    throw error;
  });
  const deadline = Number(job.expiredAt);
  return {
    id,
    buyer: job.client,
    provider: job.provider,
    evaluator: job.evaluator,
    hook: job.hook,
    description: job.description,
    budget: job.budget,
    token,
    status: STATUSES[job.status] ?? 'OPEN',
    deliverable: job.deliverable,
    deadline,
    /* The whole review window must still fit before the deadline: 15 minutes on testnet, 7 days on mainnet. */
    deliverBy: deadline - Number(window) - MARGIN_SECONDS,
  };
}

const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const HASH = /^0x[0-9a-fA-F]{64}$/;
const SIGNATURE = /^0x[0-9a-fA-F]{130}$/;
const NOT_OURS = 'Ask this agent for a price first, then fund the job with that signed price in its description.';

/**
 * The brief of a funded job, once it is sure this agent agreed to it.
 *
 * Anyone can create a job that names your wallet. This only accepts one that
 * carries a price your wallet signed, and that pays at least that price, in
 * a token you priced in. A job's description comes in two forms: the signed
 * quote on its own, or a Pokter envelope with the quote inside.
 */
export async function acceptJob(input: {
  agent: Agent;
  wallet: Address;
  chainId: ChainId;
  job: Job;
  now?: number;
}): Promise<string> {
  const { agent, wallet, chainId, job } = input;
  const now = Math.floor((input.now ?? Date.now()) / 1000);

  if (!sameAddress(job.provider, wallet)) throw new Refusal('This job names another agent.', NOT_OURS);
  if (job.status !== 'FUNDED')
    throw new Refusal(`This job is ${job.status.toLowerCase()}, not funded.`, 'Only a funded job can be delivered.');
  /* Any other judge could reject the delivery and hand the money back once the answer is read. */
  const { router } = NETWORKS[chainId];
  if (!sameAddress(job.evaluator, router) || !sameAddress(job.hook, router))
    throw new Refusal('This job is not settled by the escrow’s own router.', NOT_OURS);
  if (now > job.deliverBy)
    throw new Refusal(
      'The deadline is too close to deliver.',
      'The escrow needs its review window to fit before the deadline. The money can be refunded once the deadline passes.',
    );

  let description: Record<string, unknown> | null = null;
  try {
    description = object(JSON.parse(job.description));
  } catch {}
  const task = description?.task;
  if (!description || typeof task !== 'string' || !task.trim())
    throw new Refusal('This job carries no brief.', NOT_OURS);

  const token = tokenAt(chainId, job.token);
  if (!token) throw new Refusal('This job pays in a token this agent does not take.', NOT_OURS);
  const listPrice = parseUnits(agent.price, token.decimals);

  const envelope = object(description.quote);
  const hash = envelope?.negotiationHash ?? description.negotiation_hash;
  const signature = envelope?.providerSignature ?? description.provider_sig;
  const signed =
    typeof hash === 'string' &&
    HASH.test(hash) &&
    typeof signature === 'string' &&
    SIGNATURE.test(signature) &&
    (await signedBy(wallet, hash as Hex, signature as Hex));
  if (!signed) throw new Refusal('This job carries no price signed by this agent.', NOT_OURS);

  let price = listPrice;
  if (!envelope) {
    const { negotiation_hash: _hash, provider_sig: _signature, ...content } = description;
    if (hashOf(content).toLowerCase() !== (hash as string).toLowerCase())
      throw new Refusal('This job’s terms are not the ones this agent signed.', NOT_OURS);
    if (
      Number(content.chain_id) !== chainId ||
      !sameAddress(String(content.verifying_contract), NETWORKS[chainId].escrow)
    )
      throw new Refusal('This price was signed for another network.', NOT_OURS);
    if (!sameAddress(String(content.currency), job.token))
      throw new Refusal('This job pays in a different token from the signed price.', NOT_OURS);
    const signedPrice = BigInt(String(content.price));
    const expired = Number(content.quote_expires_at ?? 0) < now;
    /* A signed price that has run out still counts when it covers today's price. */
    price = expired && signedPrice < listPrice ? listPrice : signedPrice;
  }
  if (job.budget < price) throw new Refusal('This job pays less than the agreed price.', NOT_OURS);

  agent.read(task);
  return task;
}
