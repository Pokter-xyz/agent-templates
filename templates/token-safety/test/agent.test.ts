import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { refusalOf } from '@pokter/agent-kit/test';
import { toFunctionSelector } from 'viem';

import agent from '../src/agent.ts';
import { PROBE_CODE } from '../src/probe-code.ts';
import { powersIn } from '../src/token.ts';
import type { Trade } from '../src/trade.ts';
import { judge } from '../src/verdict.ts';

type Facts = Parameters<typeof judge>[0];
const OWNER = '0x306A785375989685DE4ec9a75261959773D6DF9d';
const worked = (buyTax = 0, sellTax = 0): Trade => ({ stopped: 'done', buyTax, sellTax });
const token = (over: Partial<Facts> = {}): Facts => ({
  isContract: true,
  isWrappedBnb: false,
  name: 'Good',
  symbol: 'GOOD',
  trade: worked(),
  owner: { address: null, renounced: true, isContract: null },
  powers: [],
  implementation: null,
  pool: null,
  poolUsd: 1e6,
  poolLocked: 0,
  ownerHolds: null,
  burned: 0,
  ...over,
});
const said = (facts: Partial<Facts>) => {
  const { verdict, reasons } = judge(token(facts));
  return `${verdict}: ${reasons.map(({ finding }) => finding).join(' ')}`;
};

test('a token is read from the brief, and asked for when missing', () => {
  assert.equal(
    agent.read('is 0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82 ok?'),
    '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
  );
  assert.match(refusalOf(agent, 'Is CAKE safe?')?.need ?? '', /contract address/);
});

test('nothing wrong is Safe', () => {
  assert.match(said({}), /^Safe: A practice buy and sell both worked\. Buying takes 0% and selling takes 0%/);
});

test('a token that cannot be sold, or takes a lot, is Avoid', () => {
  assert.match(said({ trade: { stopped: 'sell failed', buyTax: 0, sellTax: null } }), /^Avoid: .*honeypot/);
  assert.match(said({ trade: { stopped: 'nothing received', buyTax: 1, sellTax: null } }), /^Avoid/);
  assert.match(said({ trade: { stopped: 'approve failed', buyTax: 0, sellTax: null } }), /^Avoid/);
  assert.match(said({ trade: worked(0.02, 0.1) }), /^Avoid: .*selling takes 10%/);
  assert.match(said({ isContract: false }), /^Avoid: .*wallet, not a token/);
});

test('what could not be tested is Caution, never Safe', () => {
  assert.match(said({ trade: null }), /^Caution: .*could not be practised/);
  for (const stopped of ['no pool', 'buy failed', 'no sell price'] as const)
    assert.match(said({ trade: { stopped, buyTax: null, sellTax: null } }), /^Caution/);
});

test('an owner who can change the rules is named, with what they can do', () => {
  const owner = { address: OWNER, renounced: false, isContract: false } as const;
  assert.match(
    said({ owner, powers: ['mint more', 'change fees'] }),
    new RegExp(`^Caution: .*the wallet ${OWNER}, can: mint more, change fees`),
  );
  assert.match(
    said({ owner: { ...owner, isContract: true }, powers: ['mint more'] }),
    /the contract 0x.*its own code allows/,
  );
  assert.match(said({ owner: { ...owner, isContract: null }, powers: ['mint more'] }), /Its owner, 0x/);
  assert.match(said({ owner }), /^Safe: .*has an owner/);
  assert.match(said({ powers: ['mint more'] }), /^Safe: .*gave up control/);
  assert.match(said({ implementation: OWNER }), /^Caution: .*code can be replaced/);
  assert.match(said({ owner, ownerHolds: 0.4 }), /^Caution: .*holds 40% of all tokens/);
});

test('a small pool matters more when someone can empty it', () => {
  const owner = { address: OWNER, renounced: false, isContract: false } as const;
  assert.match(said({ poolUsd: 5_000 }), /^Caution: .*5,000 USD, so even a small trade/);
  assert.match(said({ owner, poolUsd: 100_000, poolLocked: 0.1 }), /^Caution: .*Only 10% of that small pool/);
  assert.match(said({ owner, poolUsd: 100_000, poolLocked: 0.95 }), /^Safe: .*95% of that pool is locked/);
});

test('powers are recognised from the functions in the code', () => {
  const code = `0x6080${toFunctionSelector('mint(address,uint256)').slice(2)}5b${toFunctionSelector('pause()').slice(2)}`;
  assert.deepEqual(powersIn(code), ['mint more', 'stop trading']);
  assert.deepEqual(powersIn('0x6080'), []);
});

const solc = (() => {
  try {
    return execFileSync('solc', ['--version'], { encoding: 'utf8' });
  } catch {
    return '';
  }
})();

test('the practice-trade code is what its source compiles to', {
  skip: !solc.includes('0.8.26') && 'needs solc 0.8.26',
}, () => {
  const source = fileURLToPath(new URL('../contracts/TradeProbe.sol', import.meta.url));
  const out = execFileSync('solc', ['--optimize', '--no-cbor-metadata', '--bin-runtime', source], { encoding: 'utf8' });
  assert.equal(`0x${out.trim().split('\n').at(-1)}`, PROBE_CODE);
});
