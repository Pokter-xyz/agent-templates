import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testContext } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';

/** Reads the real chain. Run it with: LIVE=1 npm test */
test('CAKE can be bought and sold in practice', {
  skip: !process.env.LIVE && 'set LIVE=1 to read the chain',
}, async () => {
  const answer = await agent.run(agent.read(agent.skill.examples[0]), testContext());
  const { buy_tax_pct, sell_tax_pct, cannot_be_sold } = answer.measured as Record<string, unknown>;
  assert.deepEqual([buy_tax_pct, sell_tax_pct, cannot_be_sold], [0, 0, false]);
});
