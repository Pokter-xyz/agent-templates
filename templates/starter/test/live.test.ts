import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testContext } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';

/** Reads the real chain. Run it with: LIVE=1 npm test */
test('the example gets a real answer', { skip: !process.env.LIVE && 'set LIVE=1 to read the chain' }, async () => {
  const answer = await agent.run(agent.read(agent.skill.examples[0]), testContext());
  assert.ok(Number(answer.as_of_block) > 0 && Number(answer.stablecoins_total) >= 0);
});
