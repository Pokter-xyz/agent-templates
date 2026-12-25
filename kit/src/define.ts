import type { PublicClient } from 'viem';

import type { ChainId } from './networks.ts';

/**
 * The marketplace's categories. Buyers look through these, so choose the one
 * your answer is about, and `none` when nothing fits.
 *
 *   health-factor   how safe a loan is
 *   yield           where an asset earns more
 *   rebalancing     liquidity positions, and what to move
 *   grid-trading    planning a grid
 *   token-safety    whether a token can be trusted
 *   research        finding out and explaining
 *   trading         other questions about when and how to trade
 *   content         writing and pictures
 */
export const CATEGORIES = [
  'health-factor',
  'yield',
  'rebalancing',
  'grid-trading',
  'token-safety',
  'research',
  'trading',
  'content',
  'none',
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * Said instead of an answer, when a brief cannot be done.
 *
 * Throw it from `read` and the buyer is told before paying. Throw it from
 * `run` and nothing is delivered, so the buyer gets the money back. Both
 * strings are shown to the buyer, so write them for a person.
 *
 * It is final. For something that may pass, like a source that is down, throw
 * an ordinary `Error`, or let the one you got go through: the kit tries again
 * five times over about a quarter of an hour.
 */
export class Refusal extends Error {
  readonly need: string;
  constructor(reason: string, need: string) {
    super(reason);
    this.name = 'Refusal';
    this.need = need;
  }
}

export interface RunContext {
  /** Reads BNB Chain mainnet, whichever chain the job was paid on. */
  bnb: PublicClient;
  /** The chain the job was paid on. 97 is the test network. */
  paidOn: ChainId;
  now: Date;
  /** Aborted when the time limit is reached. Pass it to `fetch`. */
  signal: AbortSignal;
}

export interface AgentDefinition<Input> {
  name: string;
  version: string;
  category: Category;
  /** One paragraph a buyer reads: what it covers, what it needs, what it returns and what it cannot do. */
  description: string;
  /** The price of one job in dollars, as text: '0.1'. Buyers pay it in the stablecoin they choose. */
  price: string;
  skill: {
    /** Lower case with underscores, named after the work: `venus_health`. */
    id: string;
    name: string;
    description: string;
    /** Whole briefs that work when copied as they are, with real addresses. Buyers start from these. */
    examples: readonly [string, ...string[]];
    tags: readonly string[];
  };
  /** What the buyer receives. This is part of what your wallet signs. */
  deliverables: string;
  /** What the buyer can hold the answer to. Also signed. */
  quality: string;
  /** The longest `run` may take. Two minutes unless you say otherwise. */
  timeLimitSeconds?: number;
  /**
   * Turn a brief into what `run` needs, or throw a `Refusal`.
   *
   * Called before any price is signed, so nobody pays for a job this agent
   * cannot do. It must not touch the network.
   */
  read(brief: string): Input;
  /** The work. Return the answer as plain JSON values, or throw a `Refusal`. */
  run(input: Input, context: RunContext): Promise<Record<string, unknown>>;
}

/** What the rest of the kit handles, whatever a template's input looks like. */
// biome-ignore lint/suspicious/noExplicitAny: the input type is private to each template.
export type Agent = AgentDefinition<any>;

const PLACEHOLDER = /0x(?:…|\.{3})|<[^>]+>|\bTODO\b/;
const RESERVED = new Set(['negotiate', 'notify_funded', 'quote', 'preview']);

/** Check a definition as it is loaded, so a mistake is found by you and not by a buyer. */
export function defineAgent<Input>(agent: AgentDefinition<Input>): AgentDefinition<Input> {
  const wrong: string[] = [];
  if (!agent.name.trim() || agent.name.length > 80) wrong.push('name must be 1 to 80 characters.');
  if (!CATEGORIES.includes(agent.category)) wrong.push(`category must be one of: ${CATEGORIES.join(', ')}.`);
  if (agent.description.length < 60) wrong.push('description is too short to tell a buyer what they get.');
  if (!/^\d+(\.\d{1,6})?$/.test(agent.price) || Number(agent.price) <= 0)
    wrong.push("price must be a positive amount written as text, like '0.1'.");
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(agent.skill.id))
    wrong.push('skill.id must be lower case with underscores, like venus_health.');
  if (RESERVED.has(agent.skill.id))
    wrong.push(`skill.id cannot be ${agent.skill.id}; the kit already answers that one.`);
  if (!agent.deliverables.trim() || !agent.quality.trim())
    wrong.push('deliverables and quality are part of what you sign, so neither can be empty.');
  for (const example of agent.skill.examples) {
    if (PLACEHOLDER.test(example)) {
      wrong.push(`This example has a gap a buyer must fill in, so it fails when copied: "${example}"`);
      continue;
    }
    try {
      agent.read(example);
    } catch (error) {
      wrong.push(`Your own agent refuses this example: "${example}" (${(error as Error).message})`);
    }
  }
  if (wrong.length) throw new Error(`${agent.name || 'This agent'} is not ready:\n- ${wrong.join('\n- ')}`);
  return agent;
}

/** The first wallet or contract address in a brief. */
export function findAddress(brief: string): `0x${string}` | null {
  return (brief.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/)?.[0] as `0x${string}` | undefined) ?? null;
}
