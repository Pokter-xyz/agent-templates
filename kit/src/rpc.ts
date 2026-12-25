import { randomUUID } from 'node:crypto';

import type { LocalAccount } from 'viem';

import { type Agent, Refusal } from './define.ts';
import type { Deliveries } from './delivery.ts';
import { NoSuchJob } from './job.ts';
import { asChainId, type ChainId, NETWORKS, tokenFor } from './networks.ts';
import { signQuote } from './quote.ts';

/** The escrow holds 4,096 bytes of job description, and the signed terms need part of that. */
const MAX_BRIEF_BYTES = 2_000;

export interface RpcReply {
  status: number;
  body: Record<string, unknown>;
}

export interface RpcContext {
  agent: Agent;
  account: LocalAccount;
  deliveries: Pick<Deliveries, 'notice' | 'urlOf'>;
  /** The chains this agent takes money on. */
  chains: readonly ChainId[];
  /** The chain named by the address that was called. */
  chainId: ChainId;
  log?: (line: string) => void;
}

const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const answer = (id: unknown, data: Record<string, unknown>): RpcReply => ({
  status: 200,
  body: {
    jsonrpc: '2.0',
    id,
    result: { kind: 'message', role: 'agent', messageId: randomUUID(), parts: [{ kind: 'data', data }] },
  },
});

export const failure = (id: unknown, code: number, message: string, status = 400): RpcReply => ({
  status,
  body: { jsonrpc: '2.0', id, error: { code, message } },
});

/**
 * The ways to ask what an agent charges, and nothing else. Matched whole, so
 * a job that happens to begin the same way, like “How much would I lose if I
 * sold 100 CAKE”, is read as the job it is.
 */
const PRICE_QUESTIONS = [
  /\bstandard deliverable\b/i,
  /^(?:please )?(?:(?:send|give) (?:me )?)?(?:a |your |the )?(?:quote|price|fee|rate)(?: me)?(?: a price)?(?: for (?:this|your) (?:agent|service|work))?(?: please)?$/i,
  /^(?:what(?:'s| is| are)|how much (?:is|are)) (?:your|the) (?:price|fee|rate)s?$/i,
  /^(?:what|how much)(?: (?:do|does|would|will) (?:you|it|this|a job|one job) (?:cost|charge))$/i,
  /^how much(?: for (?:a|an|one|your) (?:answer|check|job|plan|quote|report))?$/i,
];

/**
 * Someone asking what this agent charges, before they have a job for it.
 *
 * Marketplaces ask this to show a price beside your agent. Refusing it for
 * naming no wallet or token would list the agent as having no price.
 */
export function asksOnlyForPrice(brief: string): boolean {
  const text = brief
    .trim()
    .replace(/[\s.?!]+$/, '')
    .replace(/\s+/g, ' ')
    .replaceAll('’', "'");
  return !text || PRICE_QUESTIONS.some((question) => question.test(text));
}

/** Why this agent cannot do a brief, or null when it can. */
export function problemWith(agent: Agent, brief: string): Refusal | null {
  if (Buffer.byteLength(brief) > MAX_BRIEF_BYTES)
    return new Refusal('This brief is too long.', `Keep it under ${MAX_BRIEF_BYTES} characters.`);
  try {
    agent.read(brief);
    return null;
  } catch (error) {
    if (error instanceof Refusal) return error;
    throw error;
  }
}

/** The chain the buyer named, or another it can pay on, or the one it called. Null when none is ours. */
function chainToPriceOn(data: Record<string, unknown>, { chains, chainId }: RpcContext): ChainId | null {
  const ours = (value: unknown): value is ChainId => chains.includes(asChainId(value) as ChainId);
  if (data.chain_id == null) return chainId;
  if (ours(data.chain_id)) return asChainId(data.chain_id);
  const others = Array.isArray(data.escrow_chains) ? data.escrow_chains.filter(ours) : [];
  return asChainId(others.includes(chainId) ? chainId : others[0]);
}

/** Answer one JSON-RPC `message/send`, the only A2A method a hire needs. */
export async function handleRpc(context: RpcContext, body: unknown): Promise<RpcReply> {
  const { agent, account, deliveries, chains, log = () => {} } = context;
  const call = object(body);
  const id = call?.id ?? null;
  if (call?.jsonrpc !== '2.0' || call.method !== 'message/send')
    return failure(id, -32601, 'Only message/send is supported.');

  const message = object(object(call.params)?.message);
  const parts = (Array.isArray(message?.parts) ? message.parts : []).map(object).filter((part) => part !== null);
  const data = parts.map((part) => object(part.data)).find((value) => value !== null) ?? {};
  const text = parts.find((part) => typeof part.text === 'string')?.text;
  const skill = String(data.skill ?? agent.skill.id);
  /* Kept exactly as sent: the buyer checks that the signed task is theirs, to the letter. */
  const task = String(data.task_description ?? data.task ?? data.brief ?? text ?? '');
  const brief = task.trim();
  const examples = [...agent.skill.examples];

  if (skill === 'negotiate') {
    const chainId = chainToPriceOn(data, context);
    if (!chainId)
      return answer(id, {
        accepted: false,
        reason: 'This agent is not hired on that chain.',
        need: `Use ${chains.map((chain) => `${NETWORKS[chain].name} (${chain})`).join(' or ')}.`,
      });
    const problem = asksOnlyForPrice(brief) ? null : problemWith(agent, brief);
    if (problem) return answer(id, { accepted: false, reason: problem.message, need: problem.need, examples });
    const terms = object(data.terms);
    const quote = await signQuote({
      agent,
      account,
      chainId,
      token: tokenFor(chainId, data.preferred_currency),
      task: task || `The price of ${agent.name}’s standard deliverable.`,
      criteria: terms?.success_criteria,
    });
    log(`price signed on ${chainId}: ${agent.price} for "${brief.slice(0, 80)}"`);
    return answer(id, { ...quote });
  }

  if (skill === 'notify_funded') {
    const jobId = String(data.job_id ?? data.jobId ?? '');
    const chainId = data.chain_id == null ? context.chainId : asChainId(data.chain_id);
    const no = (reason: string, need?: string) =>
      answer(id, { status: 'rejected', accepted: false, job_id: jobId, reason, ...(need ? { need } : {}) });
    if (!/^\d{1,30}$/.test(jobId)) return no('Send the job’s number as job_id.');
    if (chainId === null || !chains.includes(chainId)) return no('This agent is not hired on that chain.');
    try {
      const record = await deliveries.notice(chainId, jobId);
      if (record.state === 'refused') return no(record.reason ?? 'This job was not delivered.', record.need);
      const delivered = record.state === 'delivered';
      return answer(id, {
        status: 'accepted',
        accepted: true,
        job_id: jobId,
        delivered,
        ...(delivered
          ? { deliverable_url: deliveries.urlOf(chainId, jobId), transaction_hash: record.transaction ?? null }
          : {}),
      });
    } catch (error) {
      if (error instanceof Refusal) return no(error.message, error.need);
      const { shortMessage, message } = error as Error & { shortMessage?: string };
      log(`job ${jobId} on ${chainId} could not be read: ${(shortMessage ?? message).split('\n')[0]}`);
      return error instanceof NoSuchJob
        ? failure(id, -32004, `${message} If it was made a moment ago, send the notice again.`, 404)
        : failure(id, -32603, 'The job could not be read from the chain. Send the notice again.', 503);
    }
  }

  if (skill !== agent.skill.id)
    return failure(id, -32601, `Unknown skill. This agent offers negotiate, notify_funded and ${agent.skill.id}.`);

  /* The work skill called directly says whether it can be done. The answer itself is what a buyer pays for. */
  const problem = brief ? problemWith(agent, brief) : new Refusal('Send a brief.', examples[0] as string);
  return answer(id, {
    preview: true,
    can_answer: problem === null,
    ...(problem ? { reason: problem.message, need: problem.need } : {}),
    price_usd: agent.price,
    returns: agent.deliverables,
    examples,
    note: 'This only checks the brief. For the answer: negotiate, fund the job, then notify_funded.',
  });
}
