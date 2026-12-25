import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusalOf } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';
import { answer, apyFrom, netPct, type Option, type Question, readQuestion, swapLosesTooMuch } from '../src/answer.ts';

const at = { block: '1', time: '2026-12-25T00:00:00Z' };
const question = (over: Partial<Question> = {}): Question => ({
  amount: 1_000,
  asset: 'USDT',
  earningPct: 0,
  days: 30,
  worthPoints: 0.5,
  ...over,
});
const option = (over: Partial<Option> = {}): Option => ({
  venue: 'Venus USDT',
  market: '0x1',
  asset: 'USDT',
  apyPct: 4,
  method: 'exact',
  swapUsd: 0,
  gasUsd: 0,
  roomUsd: null,
  withdrawableUsd: 1e6,
  sources: [],
  ...over,
});

test('a brief is read for the amount, the coin and the rest', () => {
  assert.deepEqual(readQuestion('Where should 1,000 USDT earn the most?'), question());
  assert.deepEqual(
    readQuestion('2.5k usdc currently earning 2%, holding 6 weeks, better by at least 1 point?'),
    question({ amount: 2_500, asset: 'USDC', earningPct: 2, days: 42, worthPoints: 1 }),
  );
  assert.equal(readQuestion('100 USDe')?.asset, 'USDe');
  assert.equal(readQuestion('Where do I earn the most?'), null);
  assert.equal(readQuestion('0 USDT'), null);
  assert.match(refusalOf(agent, 'Best yield please')?.need ?? '', /1000 USDT/);
});

test('one-off costs weigh more on small amounts and short stays', () => {
  // 4% a year, minus 1 dollar on 1,000 spread over 30 days: 0.1% x 365 / 30 = 1.2167 points.
  assert.equal(netPct(option({ swapUsd: 1 }), question()).toFixed(4), '2.7833');
  assert.equal(netPct(option({ swapUsd: 1 }), question({ days: 365 })).toFixed(1), '3.9');
  assert.equal(netPct(option({ swapUsd: 1 }), question({ amount: 100 })).toFixed(3), '-8.167');
});

test('a rate per block becomes a yearly rate, compounded daily', () => {
  assert.equal(apyFrom(0n), 0);
  const tenPercent = BigInt(Math.round((0.1 / 70_080_000) * 1e18));
  assert.equal(apyFrom(tenPercent).toFixed(2), '10.52');
});

test('it says to move only when the best is better by enough', () => {
  const options = [option(), option({ venue: 'Venus USDC', asset: 'USDC', apyPct: 6, swapUsd: 1 })];
  const move = answer(question(), options, at);
  assert.equal(move.recommend, true);
  assert.equal(move.best?.venue, 'Venus USDC'); // 6 - 1.2167 = 4.783 beats 4
  assert.equal(move.runner_up?.venue, 'Venus USDT');
  const stay = answer(question({ earningPct: 4.5 }), options, at);
  assert.equal(stay.recommend, false);
  assert.match(stay.summary, /^Stay put.*only 0\.28 points above your 4\.5%/);
  assert.match(answer(question({ earningPct: 9 }), options, at).summary, /4\.22 points below your 9%/);
});

test('a full market, a thin exit and a thin pool are each said', () => {
  const full = answer(question(), [option({ roomUsd: 10 })], at);
  assert.equal(full.recommend, false);
  assert.match(full.summary, /No market can take this amount/);
  assert.match(answer(question(), [option({ withdrawableUsd: 10 })], at).markets[0]?.exit_warning ?? '', /Only 10 USD/);
  assert.equal(swapLosesTooMuch(21, 1_000), true);
  assert.equal(swapLosesTooMuch(19, 1_000), false);
  const thin = answer(question(), [option(), { venue: 'Venus DAI', reason: 'The pool is too thin.' }], at);
  assert.deepEqual(thin.out_of_reach, [{ venue: 'Venus DAI', reason: 'The pool is too thin.' }]);
});
