import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusalOf } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';
import { dailyMovement, gridPlan, readRequest } from '../src/plan.ts';

const request = { asset: 'BNB', budget: 1_000, range: null, grids: null, days: 7 } as const;
const near = (actual: number, expected: number, off = 1e-6) =>
  assert.ok(Math.abs(actual - expected) < off, `${actual} is not ${expected}`);

test('a brief is read for the asset, the budget and the rest', () => {
  assert.deepEqual(readRequest('Grid plan for BNB with 1000 USDT'), request);
  assert.deepEqual(readRequest('eth grid, $1.5k, ±8%, 12 grids'), {
    asset: 'ETH',
    budget: 1_500,
    range: { pct: 8 },
    grids: 12,
    days: 7,
  });
  assert.deepEqual(readRequest('BTCB with 2,000 USDT between 80,000-95,000 for 14 days'), {
    asset: 'BTC',
    budget: 2_000,
    range: { lower: 80_000, upper: 95_000 },
    grids: null,
    days: 14,
  });
  assert.equal(readRequest('A grid for DOGE with 100 USDT'), null);
  assert.match(refusalOf(agent, 'Grid for BNB')?.need ?? '', /how many USDT/);
});

test('movement does not depend on how far apart the prices are', () => {
  // 1% every hour is √24 % a day. The same walk seen every second hour moves √2 % at a time.
  const walk = (hours: number, change: number) =>
    Array.from({ length: 40 }, (_, index) => ({
      time: index * hours * 3_600,
      price: index % 2 ? Math.exp(change) : 1,
    }));
  near(dailyMovement(walk(1, 0.01)) as number, 0.01 * Math.sqrt(24));
  near(dailyMovement(walk(2, 0.01 * Math.SQRT2)) as number, 0.01 * Math.sqrt(24));
  assert.equal(dailyMovement(walk(1, 0.01).slice(0, 12)), null);
});

test('the budget is spent exactly, and levels are the same step apart', () => {
  const plan = gridPlan({
    request: { ...request, range: { lower: 500, upper: 700 }, grids: 10 },
    price: 600,
    fee: 0.0005,
    movement: 0.03,
  });
  const { buy_orders: buys, sell_orders: sells } = plan.grid;
  assert.equal(buys.length + sells.length, 11);
  near(plan.setup.per_order_usdt * 11, 1_000, 0.1);
  near(((700 / 500) ** 0.1 - 1) * 100, plan.grid.step_pct, 1e-3);
  assert.ok(buys.every(({ price }) => price < 600) && sells.every(({ price }) => Number(price) > 600));
  near(plan.after_fees.per_round_trip_pct, plan.grid.step_pct - 0.1, 1e-3);
  assert.deepEqual(plan.warnings, []);
});

test('the range widens with movement and time', () => {
  const plan = gridPlan({ request, price: 600, fee: 0.0005, movement: 0.03 });
  near(plan.range.upper, 600 * Math.exp(1.65 * 0.03 * Math.sqrt(7)), 0.01);
  near(plan.range.lower * plan.range.upper, 600 * 600, 1);
  assert.match(plan.range.why, /nine times in ten over 7 days, moving 3% a day/);
});

test('its own steps always clear the fee, and yours are checked', () => {
  for (const fee of [0.0001, 0.0005, 0.0025])
    for (const movement of [0.01, 0.05, 0.2]) {
      const plan = gridPlan({ request, price: 600, fee, movement });
      assert.ok(plan.after_fees.per_round_trip_pct > 0, `${fee} ${movement}`);
    }
  const tight = gridPlan({
    request: { ...request, range: { pct: 2 }, grids: 100 },
    price: 600,
    fee: 0.0025,
    movement: null,
  });
  assert.match(tight.warnings.join(), /every round trip loses/);
});

test('a range the price has left is said', () => {
  const plan = gridPlan({
    request: { ...request, range: { lower: 700, upper: 800 } },
    price: 600,
    fee: 0.0005,
    movement: null,
  });
  assert.match(plan.warnings.join(), /outside this range/);
  assert.equal(plan.grid.buy_orders.length, 0);
});
