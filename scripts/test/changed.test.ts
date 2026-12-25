import assert from 'node:assert/strict';
import { test } from 'node:test';

import { affected } from '../changed.mjs';

const all = ['health-factor', 'starter', 'yield'];

test('a changed template is tried, and one that was removed is not', () => {
  assert.deepEqual(affected(['templates/yield/src/agent.ts', 'templates/gone/README.md'], all), ['yield']);
});

test('a change to the kit tries a small template and a real one', () => {
  assert.deepEqual(affected(['kit/src/job.ts', 'templates/yield/README.md'], all), [
    'health-factor',
    'starter',
    'yield',
  ]);
});

test('a change to a guide tries none', () => {
  assert.deepEqual(affected(['README.md', 'docs/kit.md'], all), []);
});
