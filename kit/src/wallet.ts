import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';

import type { Hex } from 'viem';
import { generatePrivateKey, type PrivateKeyAccount, privateKeyToAccount } from 'viem/accounts';

import { asChainId, type ChainId } from './networks.ts';

/** Settings come from the environment, or from a `.env` file beside your agent. */
export function loadEnv(file = '.env'): void {
  if (existsSync(file)) process.loadEnvFile(file);
}

/** The wallet that signs this agent's prices, delivers its work and is paid for it. */
export function agentWallet(): PrivateKeyAccount {
  const key = process.env.AGENT_PRIVATE_KEY?.trim();
  if (!key) throw new Error('This agent has no wallet yet. Run: npm run wallet');
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('AGENT_PRIVATE_KEY must be 0x followed by 64 characters.');
  return privateKeyToAccount(key as Hex);
}

/**
 * Make a new wallet and keep its key in `.env`, readable only by you. The key
 * is never printed, and a key already there is never replaced.
 */
export function createWallet(file = '.env'): PrivateKeyAccount {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (/^[ \t]*AGENT_PRIVATE_KEY[ \t]*=[ \t]*\S/m.test(before))
    throw new Error(`${file} already holds a wallet. Nothing was changed.`);
  const key = generatePrivateKey();
  const kept = before.replace(/^[ \t]*AGENT_PRIVATE_KEY[ \t]*=.*\n?/m, '');
  if (!before) closeSync(openSync(file, 'wx', 0o600));
  writeFileSync(file, `${kept}${kept && !kept.endsWith('\n') ? '\n' : ''}AGENT_PRIVATE_KEY=${key}\n`, { mode: 0o600 });
  return privateKeyToAccount(key);
}

/** The chains this agent is hired on. Only the test network, until you name mainnet yourself. */
export function chainsFromEnv(): ChainId[] {
  const asked = (process.env.CHAINS ?? '97').split(',').map((text) => text.trim());
  const chains = asked.map(asChainId);
  if (chains.some((chain) => chain === null)) throw new Error('CHAINS takes 97, 56, or both: CHAINS=97,56');
  return [...new Set(chains as ChainId[])];
}

export function publicUrlFromEnv(port: number): string {
  return (process.env.PUBLIC_URL?.trim() || `http://localhost:${port}`).replace(/\/+$/, '');
}
