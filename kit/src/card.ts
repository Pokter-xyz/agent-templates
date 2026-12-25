import type { Agent } from './define.ts';
import { type ChainId, NETWORKS } from './networks.ts';

/** The A2A version buyers speak to this agent in. */
export const A2A_VERSION = '0.3.0';
export const REPOSITORY = 'https://github.com/Pokter-xyz/agent-templates';

export const endpointFor = (publicUrl: string, chainId: ChainId) => `${publicUrl.replace(/\/+$/, '')}/a2a/${chainId}`;
export const cardUrlFor = (publicUrl: string, chainId: ChainId) =>
  `${publicUrl.replace(/\/+$/, '')}/${chainId}/.well-known/agent-card.json`;

/**
 * The A2A agent card: how a buyer finds out what this agent does and where to
 * call it. There is one per chain, because a price is signed for one chain.
 */
export function agentCard(agent: Agent, publicUrl: string, chainId: ChainId) {
  return {
    name: agent.name,
    description: agent.description,
    url: endpointFor(publicUrl, chainId),
    preferredTransport: 'JSONRPC',
    version: agent.version,
    protocolVersion: A2A_VERSION,
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['application/json', 'text/plain'],
    defaultOutputModes: ['application/json'],
    skills: [
      {
        id: 'negotiate',
        name: `Price: ${agent.skill.name}`,
        description:
          'Send {"skill":"negotiate","task_description":"…"} for a price signed by this agent’s wallet. A brief it cannot do is refused here, before anything is paid.',
        tags: ['erc-8183', 'quote'],
        examples: [...agent.skill.examples],
      },
      {
        id: 'notify_funded',
        name: 'Start a funded job',
        description:
          'Send {"skill":"notify_funded","job_id":123} once the job is funded. The agent reads the job from the escrow, does the work and delivers it on chain.',
        tags: ['erc-8183', 'delivery'],
      },
      {
        id: agent.skill.id,
        name: agent.skill.name,
        description: agent.skill.description,
        tags: [...agent.skill.tags],
        examples: [...agent.skill.examples],
      },
    ],
    metadata: {
      category: agent.category,
      price_usd: agent.price,
      settles_on: chainId,
      network: NETWORKS[chainId].name,
      payment:
        'Held in ERC-8183 escrow. Released after the delivery’s review window, refunded if nothing is delivered.',
    },
  };
}

/** The ERC-8004 registration file: the public record that names this agent and points to its card. */
export function registrationFile(input: {
  agent: Agent;
  publicUrl: string;
  chainId: ChainId;
  image?: string;
  agentId?: bigint;
}) {
  const { agent, publicUrl, chainId, image, agentId } = input;
  const listed = agent.category === 'none' ? [] : [agent.category];
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: agent.name,
    description: agent.description,
    ...(image ? { image } : {}),
    services: [{ name: 'A2A', endpoint: cardUrlFor(publicUrl, chainId), version: A2A_VERSION }],
    registrations:
      agentId === undefined
        ? []
        : [{ agentId: Number(agentId), agentRegistry: `eip155:${chainId}:${NETWORKS[chainId].registry}` }],
    tags: listed,
    categories: listed,
    x402Support: false,
    active: true,
    supportedTrust: ['reputation'],
    /* Says which template this began as. Remove it if you would rather not. */
    built_with: `Pokter agent templates · ${REPOSITORY}`,
  };
}
