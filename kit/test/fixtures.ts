import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Hex, zeroHash } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { jobDescription } from '../src/buyer.ts';
import { defineAgent, Refusal } from '../src/define.ts';
import type { Escrow } from '../src/delivery.ts';
import type { Job } from '../src/job.ts';
import { NETWORKS } from '../src/networks.ts';
import { signQuote } from '../src/quote.ts';

/** Keys made up for these tests. They hold nothing anywhere. */
export const seller = privateKeyToAccount(`0x${'11'.repeat(32)}`);
export const stranger = privateKeyToAccount(`0x${'22'.repeat(32)}`);
export const buyer = privateKeyToAccount(`0x${'33'.repeat(32)}`);

export const CHAIN = 97;
export const TASK = 'Greet 0x3D7B38fE010ada44634f0Ed4AbF0d43e8543f8A8';

/** An agent whose work is counted, and can be made to fail. */
export function greeter(work: () => Promise<Record<string, unknown>> = async () => ({ greeting: 'hello' })) {
  const made = { runs: 0 };
  const agent = defineAgent({
    name: 'Greeter',
    version: '1.0.0',
    category: 'none',
    description: 'Greets a wallet politely, which is enough to test the machinery around a real agent.',
    price: '0.1',
    timeLimitSeconds: 1,
    skill: { id: 'greet', name: 'Greeting', description: 'Greets a wallet.', examples: [TASK], tags: ['test'] },
    deliverables: 'One greeting.',
    quality: 'Polite.',
    read(brief) {
      if (!brief.includes('0x')) throw new Refusal('Nobody to greet.', 'Name a wallet.');
      return brief;
    },
    async run() {
      made.runs += 1;
      return work();
    },
  });
  return { agent, made };
}

export async function fundedJob(over: Partial<Job> = {}, signer = seller, task = TASK): Promise<Job> {
  const [token] = NETWORKS[CHAIN].tokens;
  const quote = await signQuote({ agent: greeter().agent, account: signer, chainId: CHAIN, token, task });
  const now = Math.floor(Date.now() / 1000);
  return {
    id: '7',
    buyer: buyer.address,
    provider: seller.address,
    evaluator: NETWORKS[CHAIN].router,
    hook: NETWORKS[CHAIN].router,
    description: jobDescription(quote),
    budget: 100_000_000_000_000_000n,
    token: token.address,
    status: 'FUNDED',
    deliverable: zeroHash,
    deadline: now + 7_200,
    deliverBy: now + 6_000,
    ...over,
  };
}

/** An escrow held in memory, with switches for the ways a chain misbehaves. */
export function pretendEscrow(job: Job) {
  const state = {
    job,
    reads: 0,
    sent: [] as { hash: Hex; url: string }[],
    sending: 0,
    mostAtOnce: 0,
    /** What `confirm` answers next. `true` once this runs out. */
    confirmations: [] as (boolean | null)[],
    /** Whether a transaction reaches the chain, even when nobody sees it land. */
    lands: true,
  };
  const escrow: Escrow = {
    async read() {
      state.reads += 1;
      return state.job;
    },
    async send(_chain, _job, hash, url) {
      state.sending += 1;
      state.mostAtOnce = Math.max(state.mostAtOnce, state.sending);
      await new Promise((resolve) => setTimeout(resolve, 5));
      state.sending -= 1;
      state.sent.push({ hash, url });
      if (state.lands) state.job = { ...state.job, status: 'SUBMITTED', deliverable: hash };
      return `0x${state.sent.length.toString(16).padStart(64, '0')}`;
    },
    async confirm() {
      return state.confirmations.length ? (state.confirmations.shift() ?? null) : true;
    },
  };
  return { escrow, state };
}

export const folder = () => mkdtempSync(join(tmpdir(), 'agent-kit-test-'));
