import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testContext } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';

/** Reads the real Venus. Run it with: LIVE=1 npm test */
test('the example gets a real answer from Venus', {
  skip: !process.env.LIVE && 'set LIVE=1 to read the chain',
}, async () => {
  const answer = await agent.run(agent.read(agent.skill.examples[0]), testContext());
  assert.match(String(answer.summary), /\w/);
  assert.equal(answer.protocol, 'Venus Core Pool, BNB Chain mainnet');
});
