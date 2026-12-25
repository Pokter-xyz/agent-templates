import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testContext } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';

/** Reads the real PancakeSwap and Chainlink. Run it with: LIVE=1 npm test */
test('the example gets a real plan', { skip: !process.env.LIVE && 'set LIVE=1 to read the chain' }, async () => {
  const plan = await agent.run(agent.read(agent.skill.examples[0]), testContext());
  const { pool_against_chainlink_pct: apart } = plan.reference_price as { pool_against_chainlink_pct: number };
  assert.ok(Math.abs(apart) < 5, `the pool and Chainlink are ${apart}% apart`);
  assert.ok((plan.movement as { prices: number }).prices > 100);
});
