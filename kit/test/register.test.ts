import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { ownName } from '../src/register.ts';
import { folder, greeter } from './fixtures.ts';

test('an agent that still has its template’s name is not registered', () => {
  const { agent } = greeter();
  const where = folder();
  const project = (startedFrom?: { name: string }) =>
    writeFileSync(join(where, 'package.json'), JSON.stringify({ name: 'my-agent', startedFrom }));

  project({ name: agent.name });
  assert.throws(() => ownName(agent, where), /its own name first/);
  project({ name: 'Another Template' });
  assert.doesNotThrow(() => ownName(agent, where));
  project();
  assert.doesNotThrow(() => ownName(agent, where));
});
