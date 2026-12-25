import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testContext } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';

/** Reads the real Venus and PancakeSwap. Run it with: LIVE=1 npm test */
test('the example gets a real answer', { skip: !process.env.LIVE && 'set LIVE=1 to read the chain' }, async () => {
  const result = await agent.run(agent.read(agent.skill.examples[0]), testContext());
  const markets = result.markets as { supply_apy_pct: number }[];
  assert.ok(markets.length >= 3);
  assert.ok(markets.every(({ supply_apy_pct }) => supply_apy_pct >= 0 && supply_apy_pct < 100));
});
