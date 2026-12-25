import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusalOf } from '@pokter/agent-kit/test';
import { getAddress } from 'viem';

import agent, { targetIn } from '../src/agent.ts';
import { fallOfAll, fallOfOne, type Loan } from '../src/distance.ts';
import { healthReport, statusOf } from '../src/report.ts';
import { healthFactor, type Position } from '../src/venus.ts';

const WALLET = '0x3D7B38fE010ada44634f0Ed4AbF0d43e8543f8A8';
const loan = (healthFactor: number | null, collateral: Loan['collateral'], debt: Loan['debt']): Position => ({
  account: getAddress(WALLET),
  block: 1n,
  time: new Date('2026-12-25T00:00:00Z'),
  healthFactor,
  liquidatable: healthFactor !== null && healthFactor < 1,
  collateral,
  debt,
});
/** A report on a loan, where the extra parts are always there. */
const report = (...position: Parameters<typeof loan>) => {
  const answer = healthReport(loan(...position));
  assert.ok('restore' in answer);
  return answer;
};

test('a brief is read for its wallet and its target', () => {
  assert.deepEqual(agent.read(`Venus health factor for ${WALLET} and the repayment that restores 1.3`), {
    account: getAddress(WALLET),
    target: 1.3,
  });
  assert.equal(agent.read(`Check ${WALLET.toUpperCase().replace('0X', '0x')}`).account, getAddress(WALLET));
  assert.match(refusalOf(agent, 'How is my loan?')?.reason ?? '', /names no wallet/);
});

test('a target that makes no sense falls back to 1.5', () => {
  assert.equal(targetIn('target health factor of 2'), 2);
  assert.equal(targetIn('restore it to 1.25'), 1.25);
  assert.equal(targetIn('target 9'), 1.5);
  assert.equal(targetIn(`send the report to ${WALLET}`), 1.5);
  assert.equal(targetIn('how close is it?'), 1.5);
});

test('the health factor comes from Venus’s own figures', () => {
  assert.equal(healthFactor(100n, 20n, 0n), 1.2);
  assert.equal(healthFactor(100n, 0n, 10n), 0.9);
  assert.equal(healthFactor(0n, 50n, 0n), null);
});

test('repayment, added collateral and price drops can be worked out by hand', () => {
  // W = 10,000 x 0.8 + 5,000 x 0.8 = 12,000 and D = 10,000, so the health factor is 1.2.
  const answer = report(
    1.2,
    { BNB: { usd: 10_000, threshold: 0.8 }, BTC: { usd: 5_000, threshold: 0.8 } },
    { USDT: 10_000 },
  );
  assert.equal(answer.status, 'watch');
  assert.equal(answer.restore.repay_usd, 2_000); // 10,000 - 12,000 / 1.5
  assert.equal(answer.restore.or_add_weighted_collateral_usd, 3_000); // 1.5 x 10,000 - 12,000
  assert.equal(answer.liquidation.all_collateral_drop_pct, 16.7); // 1 - 1 / 1.2
  assert.deepEqual(answer.liquidation.per_asset.BNB, { liquidates_alone: true, price_drop_pct: 25 }); // 2,000 / 8,000
  assert.deepEqual(answer.liquidation.per_asset.BTC, { liquidates_alone: true, price_drop_pct: 50 }); // 2,000 / 4,000
  assert.equal(answer.liquidation.assumption, 'The debt is in stablecoins, held at the oracle’s price.');
});

test('owing the asset you supply cancels out', () => {
  // 150.69 x 0.8 = 120.55 of BNB against 92.78 of BNB: at any price, both sides move together.
  const same = report(1.2993, { BNB: { usd: 150.69, threshold: 0.8 } }, { BNB: 92.78 });
  assert.equal(same.liquidation.all_collateral_drop_pct, null);
  assert.equal(same.liquidation.per_asset.BNB?.liquidates_alone, false);
  assert.match(same.summary, /Falling prices alone would not liquidate it/);
  assert.equal(same.restore.repay_usd, 12.41); // 92.78 - 120.552 / 1.5

  // W = 16,000 and D = 12,000, of which 4,000 is BNB owed against BNB supplied.
  const mixed = report(
    16_000 / 12_000,
    { BNB: { usd: 10_000, threshold: 0.8 }, BTC: { usd: 10_000, threshold: 0.8 } },
    { BNB: 4_000, USDT: 8_000 },
  );
  assert.equal(mixed.liquidation.all_collateral_drop_pct, 33.3); // 4,000 / (16,000 - 4,000)
  assert.match(mixed.liquidation.assumption, /BNB is both collateral and debt.*rest of the debt is in stablecoins/);
});

test('a few dollars of the owed asset do not hide the risk in the rest', () => {
  const answer = report(
    1.4326,
    { BTC: { usd: 75_000, threshold: 0.8 }, USDT: { usd: 12, threshold: 0.8 } },
    { USDT: 41_885 },
  );
  assert.equal(answer.liquidation.all_collateral_drop_pct, 30.2);
  assert.equal(answer.liquidation.assumption, 'The debt is in stablecoins, held at the oracle’s price.');
});

test('debt that moves in price is called approximate, and a peg is named', () => {
  assert.match(
    report(1.3, { BTC: { usd: 13_000, threshold: 1 } }, { ETH: 10_000 }).liquidation.assumption,
    /includes ETH, whose price moves too/,
  );
  assert.match(
    report(1.2, { slisBNB: { usd: 15_000, threshold: 0.8 } }, { BNB: 10_000 }).liquidation.assumption,
    /slisBNB losing value against BNB/,
  );
});

test('no debt is a plain answer, not an error', () => {
  assert.match(healthReport(loan(null, {}, {})).summary, /no Venus Core Pool position/);
  assert.match(healthReport(loan(null, { BNB: { usd: 5, threshold: 0.8 } }, {})).summary, /owes nothing/);
});

test('a loan under 1 says what to do now', () => {
  const answer = report(0.8, { BNB: { usd: 10_000, threshold: 0.8 } }, { USDT: 10_000 });
  assert.match(answer.summary, /can be liquidated now.*Repaying 4666\.67 USD restores 1\.5/);
  assert.equal(answer.liquidation.all_collateral_drop_pct, 0);
  assert.deepEqual([0.99, 1.05, 1.3, 2].map(statusOf), ['liquidatable', 'at-risk', 'watch', 'comfortable']);
});

test('the fall it reports is the fall that brings the health factor to 1', () => {
  const position: Loan = {
    collateral: { BNB: { usd: 9_000, threshold: 0.8 }, ETH: { usd: 4_000, threshold: 0.75 } },
    debt: { USDT: 5_000, BNB: 1_000 },
  };
  const at = (bnb: number, eth: number) => (9_000 * bnb * 0.8 + 4_000 * eth * 0.75) / (5_000 + 1_000 * bnb);
  const all = 1 - (fallOfAll(at(1, 1), position) as number);
  assert.ok(Math.abs(at(all, all) - 1) < 1e-9);
  const bnb = 1 - (fallOfOne('BNB', at(1, 1), position) as number);
  assert.ok(Math.abs(at(bnb, 1) - 1) < 1e-9);
  assert.equal(fallOfOne('ETH', at(1, 1), position), null);
});
