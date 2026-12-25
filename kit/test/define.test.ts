import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type AgentDefinition, defineAgent, findAddress, Refusal } from '../src/define.ts';

const good: AgentDefinition<string> = {
  name: 'Echo',
  version: '1.0.0',
  category: 'none',
  description: 'Repeats a brief back to whoever sent it, which is enough to test the machinery around it.',
  price: '0.1',
  skill: { id: 'echo', name: 'Echo', description: 'Repeats.', examples: ['Say hello'], tags: [] },
  deliverables: 'The brief, repeated.',
  quality: 'Word for word.',
  read: (brief) => brief,
  run: async (brief) => ({ said: brief }),
};

test('a good definition passes unchanged', () => {
  assert.equal(defineAgent(good), good);
});

test('mistakes are listed together, in words', () => {
  const skill = { ...good.skill, id: 'negotiate', examples: ['Check 0x… please'] as const };
  assert.throws(
    () => defineAgent({ ...good, price: '0', skill, deliverables: ' ' }),
    (error: Error) =>
      ['price must be', 'skill.id cannot be negotiate', 'gap a buyer must fill', 'neither can be empty'].every((text) =>
        error.message.includes(text),
      ),
  );
});

test('an example the agent would refuse is found before a buyer meets it', () => {
  const read = () => {
    throw new Refusal('No address here.', 'Add one.');
  };
  assert.throws(() => defineAgent({ ...good, read }), /refuses this example: "Say hello" \(No address here\.\)/);
});

test('an address is found whole or not at all', () => {
  const address = '0x3D7B38fE010ada44634f0Ed4AbF0d43e8543f8A8';
  assert.equal(findAddress(`Check ${address}, please`), address);
  assert.equal(findAddress(`Transaction ${address}${'ab'.repeat(12)}`), null);
  assert.equal(findAddress('Check 0x1234'), null);
});
