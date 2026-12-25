import { randomUUID } from 'node:crypto';

import type { ChainId } from './networks.ts';
import { asChainId, NETWORKS, sameAddress, tokenAt } from './networks.ts';
import { hashOf, type SignedQuote, signedBy, signedContent } from './quote.ts';

/*
 * The other side of a hire. The check and the rehearsal use this to call an
 * agent exactly as a marketplace does, over HTTP, knowing nothing about it
 * but its address.
 */

export type Data = Record<string, unknown>;

const object = (value: unknown): Data | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Data) : null;

export interface Call {
  status: number;
  data: Data | null;
  error: { code?: unknown; message?: unknown } | null;
  ms: number;
}

/** Send one A2A message and read the first data part of the reply. */
export async function call(endpoint: string, data: Data, timeoutMs = 12_000): Promise<Call> {
  const started = Date.now();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: randomUUID(),
      method: 'message/send',
      params: {
        message: { kind: 'message', role: 'user', messageId: randomUUID(), parts: [{ kind: 'data', data }] },
        configuration: { acceptedOutputModes: ['application/json'], blocking: true },
      },
    }),
  });
  const reply = object(await response.json().catch(() => null));
  const parts = object(reply?.result)?.parts;
  const found = (Array.isArray(parts) ? parts : []).map((part) => object(object(part)?.data)).find((part) => part);
  return { status: response.status, data: found ?? null, error: object(reply?.error), ms: Date.now() - started };
}

export const askPrice = (endpoint: string, chainId: ChainId, task: string, more: Data = {}) =>
  call(endpoint, {
    skill: 'negotiate',
    task_description: task,
    terms: { deliverables: 'The answer to the brief.', quality_standards: 'Correct at the time stated.' },
    chain_id: chainId,
    ...more,
  });

/**
 * What is wrong with a signed price, or null when a buyer could fund it.
 * `wallet` is the one the agent is registered with.
 */
export async function problemWithQuote(input: {
  data: Data;
  task: string;
  wallet: string;
  chainId: ChainId;
  now?: number;
}): Promise<string | null> {
  const { data, task, wallet, chainId } = input;
  const quote = data as unknown as SignedQuote;
  const terms = quote.response?.terms;
  if (!terms || quote.response.accepted !== true) return 'The reply holds no accepted terms.';
  if (typeof terms.price !== 'string' || !/^[1-9]\d*$/.test(terms.price))
    return 'The price must be a whole number of token units, as text.';
  if (quote.request?.task_description !== task) return 'The quote names a different task from the one sent.';
  if (hashOf(signedContent(quote)) !== quote.negotiation_hash) return 'The hash does not match the terms beside it.';
  if (!(await signedBy(wallet, quote.negotiation_hash, quote.provider_sig)))
    return `The price is not signed by the agent’s wallet, ${wallet}.`;
  if (asChainId(quote.chain_id) !== chainId) return `The price is for chain ${quote.chain_id}, not ${chainId}.`;
  if (!sameAddress(String(quote.verifying_contract), NETWORKS[chainId].escrow))
    return 'The price names a different escrow.';
  if (!tokenAt(chainId, terms.currency)) return `The price is in a token the escrow does not take: ${terms.currency}.`;
  if (quote.quote_expires_at * 1000 <= (input.now ?? Date.now())) return 'The price has already run out.';
  return null;
}

/** The job description a buyer puts on chain: everything that was signed, with the hash and signature. */
export function jobDescription(quote: SignedQuote): string {
  return JSON.stringify({
    ...signedContent(quote),
    negotiation_hash: quote.negotiation_hash,
    provider_sig: quote.provider_sig,
  });
}
