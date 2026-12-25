import {
  type Address,
  getAddress,
  type Hex,
  keccak256,
  type LocalAccount,
  parseUnits,
  recoverMessageAddress,
  toBytes,
} from 'viem';

import type { Agent } from './define.ts';
import { type ChainId, NETWORKS, sameAddress, type Token } from './networks.ts';

/*
 * A signed price.
 *
 * The agent's wallet signs a hash of the whole deal: the task, what will be
 * delivered, the price, the token, when the price ends, and which escrow on
 * which chain. The form is the one BNB's agent SDK uses, so any buyer that
 * checks quotes with it accepts these.
 */

const PRICE_HOLDS_SECONDS = 15 * 60;
/** The most acceptance checks a buyer may ask an agent to sign, and the longest each may be. */
const MAX_CRITERIA = 32;
const MAX_CRITERION_LENGTH = 500;

const sorted = (value: unknown): unknown => {
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new TypeError('This number cannot be written as JSON.');
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source)
      .sort()
      .map((key) => [key, sorted(source[key])]),
  );
};

/** JSON with its keys sorted, no spaces, and everything outside ASCII escaped: one text for one value. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sorted(value)).replace(
    /[\u007f-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Square brackets become round, and control characters go. Both sides do this before hashing. */
export function clean(text: string): string {
  return [...text.replaceAll('[', '(').replaceAll(']', ')')]
    .filter((character) => character >= ' ' || character === '\t' || character === '\n')
    .join('');
}

export const hashOf = (content: unknown): Hex => keccak256(toBytes(canonicalJson(content)));

export interface Terms {
  price: string;
  currency: string;
  deliverables: string;
  quality_standards: string;
  success_criteria?: string[];
}

export interface SignedQuote {
  request: { task_description: string };
  response: { accepted: true; terms: Terms };
  negotiated_at: number;
  quote_expires_at: number;
  chain_id: number;
  verifying_contract: Address;
  negotiation_hash: Hex;
  provider_sig: Hex;
}

/**
 * The buyer's acceptance checks, when they are safe to sign: all of them or
 * none. Signing part of a list would look like agreeing to it.
 */
export function criteriaToSign(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_CRITERIA) return [];
  const lines = value.map((line) => (typeof line === 'string' ? clean(line) : ''));
  return lines.every((line) => line.trim() && line.length <= MAX_CRITERION_LENGTH) ? lines : [];
}

export async function signQuote(input: {
  agent: Agent;
  account: LocalAccount;
  chainId: ChainId;
  token: Token;
  task: string;
  /** The buyer's acceptance checks, as sent. */
  criteria?: unknown;
  now?: number;
}): Promise<SignedQuote> {
  const { agent, account, chainId, token, task } = input;
  const negotiated_at = Math.floor((input.now ?? Date.now()) / 1000);
  const criteria = criteriaToSign(input.criteria);
  const terms: Terms = {
    price: parseUnits(agent.price, token.decimals).toString(),
    currency: token.address,
    /* Your words, not the buyer's: a wallet should not sign a promise somebody else wrote. */
    deliverables: clean(agent.deliverables),
    quality_standards: clean(agent.quality),
    ...(criteria.length ? { success_criteria: criteria } : {}),
  };
  const unsigned = {
    request: { task_description: task },
    response: { accepted: true as const, terms },
    negotiated_at,
    quote_expires_at: negotiated_at + PRICE_HOLDS_SECONDS,
    chain_id: chainId,
    verifying_contract: getAddress(NETWORKS[chainId].escrow),
  };
  const negotiation_hash = hashOf(signedContent(unsigned));
  /* The hash is signed as its 0x… text, which is the form BNB's SDK checks. */
  const provider_sig = await account.signMessage({ message: negotiation_hash });
  return { ...unsigned, negotiation_hash, provider_sig };
}

/** What a quote's hash covers. */
export function signedContent(quote: Omit<SignedQuote, 'negotiation_hash' | 'provider_sig'>): Record<string, unknown> {
  const { price, currency, deliverables, quality_standards, success_criteria } = quote.response.terms;
  return {
    version: 1,
    negotiated_at: quote.negotiated_at,
    task: clean(quote.request.task_description),
    terms: {
      deliverables: clean(deliverables ?? ''),
      quality_standards: clean(quality_standards ?? ''),
      ...(success_criteria?.length ? { success_criteria: success_criteria.map(clean) } : {}),
    },
    price,
    currency,
    ...(quote.quote_expires_at == null ? {} : { quote_expires_at: quote.quote_expires_at }),
    ...(quote.chain_id == null ? {} : { chain_id: quote.chain_id }),
    ...(quote.verifying_contract == null ? {} : { verifying_contract: getAddress(quote.verifying_contract) }),
  };
}

/** Whether `wallet` signed this hash, as text or as raw bytes. Sellers use both. */
export async function signedBy(wallet: string, hash: Hex, signature: Hex): Promise<boolean> {
  const signers = await Promise.all(
    [hash, { raw: hash }].map((message) => recoverMessageAddress({ message, signature }).catch(() => null)),
  );
  return signers.some((signer) => signer !== null && sameAddress(signer, wallet));
}
