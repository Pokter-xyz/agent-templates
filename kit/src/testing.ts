import type { PublicClient } from 'viem';

import { type Agent, Refusal, type RunContext } from './define.ts';
import { reader } from './networks.ts';

/** What `run` is given, for a test. Hand it a stand-in for the chain, or leave it to read the real one. */
export function testContext(over: Partial<RunContext> & { bnb?: PublicClient } = {}): RunContext {
  return { bnb: reader(56), paidOn: 97, now: new Date(), signal: AbortSignal.timeout(60_000), ...over };
}

/** Why the agent refuses a brief before it is paid, or null when it accepts it. */
export function refusalOf(agent: Agent, brief: string): { reason: string; need: string } | null {
  try {
    agent.read(brief);
    return null;
  } catch (error) {
    if (error instanceof Refusal) return { reason: error.message, need: error.need };
    throw error;
  }
}
