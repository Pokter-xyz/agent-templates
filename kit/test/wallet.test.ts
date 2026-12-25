import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { privateKeyToAccount } from 'viem/accounts';

import { createWallet } from '../src/wallet.ts';
import { folder } from './fixtures.ts';

const keyIn = (file: string) =>
  readFileSync(file, 'utf8').match(/^AGENT_PRIVATE_KEY=(0x[0-9a-f]{64})$/m)?.[1] as `0x${string}`;

test('a new wallet is kept in .env, readable only by its owner', () => {
  const file = join(folder(), '.env');
  const { address } = createWallet(file);
  assert.equal(privateKeyToAccount(keyIn(file)).address, address);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('other settings are kept, and a wallet is never replaced', () => {
  const file = join(folder(), '.env');
  writeFileSync(file, 'PUBLIC_URL=https://agent.example\nAGENT_PRIVATE_KEY=\nCHAINS=97');
  createWallet(file);
  const text = readFileSync(file, 'utf8');
  assert.match(text, /^PUBLIC_URL=https:\/\/agent\.example\nCHAINS=97\nAGENT_PRIVATE_KEY=0x/);
  assert.throws(() => createWallet(file), /already holds a wallet/);
  assert.equal(readFileSync(file, 'utf8'), text);
});
