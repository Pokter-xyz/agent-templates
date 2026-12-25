import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusalOf, testContext } from '@pokter/agent-kit/test';
import type { PublicClient } from 'viem';

import agent from '../src/agent.ts';

const WALLET = '0xF977814e90dA44bFA03b6295A0616a897441aceC';

test('a wallet is read from the brief, and asked for when missing', () => {
  assert.equal(agent.read(`What is in ${WALLET.toLowerCase()}?`), WALLET);
  assert.match(refusalOf(agent, 'What is in my wallet?')?.need ?? '', /0x followed by 40/);
});

test('the answer adds up', async () => {
  /* A stand-in for the chain, so this runs in a moment and never changes. */
  const bnb = {
    getBlockNumber: async () => 1_000n,
    getBalance: async () => 1_500_000_000_000_000_000n,
    readContract: async () => 2_250_000_000_000_000_000n,
  } as unknown as PublicClient;
  const answer = await agent.run(WALLET, testContext({ bnb }));
  assert.equal(answer.bnb, '1.5');
  assert.equal(answer.stablecoins_total, 9);
  assert.match(answer.summary as string, /1\.5000 BNB and 9 dollars/);
});
