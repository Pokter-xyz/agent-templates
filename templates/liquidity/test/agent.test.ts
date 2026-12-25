import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusalOf } from '@pokter/agent-kit/test';

import agent from '../src/agent.ts';
import { amountsIn, centred, describePosition, type Position } from '../src/position.ts';
import { summarise } from '../src/summary.ts';

const near = (actual: number, expected: number, off = 1e-6) =>
  assert.ok(Math.abs(actual / expected - 1) < off, `${actual} is not ${expected}`);
/** BNB at 600 USDT, with a range of about 10% either side. Token0 is USDT, as in the real pool. */
const tickOf = (bnbPrice: number) => Math.floor(Math.log(1 / bnbPrice) / Math.log(1.0001) / 10) * 10;
const at = (price: number, over: Partial<Position> = {}): Position => ({
  id: '7',
  staked: false,
  token0: { symbol: 'USDT', decimals: 18 },
  token1: { symbol: 'WBNB', decimals: 18 },
  fee: 500,
  tickLower: tickOf(660),
  tickUpper: tickOf(540),
  liquidity: 1e21,
  tick: tickOf(price),
  root: Math.sqrt(1.0001 ** tickOf(price)),
  fees: { raw0: 2e18, raw1: 0 },
  ...over,
});
const open = (position: Position) => {
  const described = describePosition(position);
  assert.ok('recentre' in described);
  return described;
};

test('a wallet is read from the brief, and asked for when missing', () => {
  assert.equal(
    agent.read('Check 0x306a785375989685de4ec9a75261959773d6df9d'),
    '0x306A785375989685DE4ec9a75261959773D6DF9d',
  );
  assert.match(refusalOf(agent, 'Are my positions in range?')?.reason ?? '', /names no wallet/);
});

test('amounts follow the standard formulas', () => {
  // A range from price 1 to 4 (ticks 0 and 13863) at price 2.25: √P = 1.5, √A = 1, √B = 2.
  const [low, high] = [0, 13_863];
  const middle = amountsIn(100, 1.5, low, high);
  near(middle.raw0, 100 * (1 / 1.5 - 1 / 2), 1e-3);
  near(middle.raw1, 100 * 0.5, 1e-9);
  assert.equal(amountsIn(100, 0.5, low, high).raw1, 0);
  near(amountsIn(100, 0.5, low, high).raw0, 50, 1e-3);
  assert.equal(amountsIn(100, 9, low, high).raw0, 0);
  near(amountsIn(100, 9, low, high).raw1, 100, 1e-3);
});

test('prices are quoted in dollars for each BNB, whichever way the pool stores them', () => {
  const { range, price_now } = open(at(600));
  assert.equal(range.unit, 'USDT for each WBNB');
  near(price_now, 600, 0.002);
  near(range.lower, 540, 0.002);
  near(range.upper, 660, 0.002);
});

test('in range earns, out of range says how far and which token is left', () => {
  assert.equal(open(at(600)).status, 'in-range');
  const above = open(at(733.3));
  assert.equal(above.status, 'out-of-range');
  assert.match(above.note, /above the range and must move 1\d(\.\d)?% to come back\. It is all USDT/);
  assert.equal(above.holds.WBNB, 0);
  const under = open(at(500));
  assert.match(under.note, /below the range and must move 8(\.\d)?%.*all WBNB/);
  assert.equal(under.holds.USDT, 0);
});

test('the plan centres the price, keeps the width and allows only the pool’s steps', () => {
  const position = at(733.3);
  const next = centred(position);
  assert.equal(next.tickUpper - next.tickLower, position.tickUpper - position.tickLower);
  assert.ok(Math.abs((next.tickLower + next.tickUpper) / 2 - position.tick) <= 10);
  assert.equal(Math.abs(next.tickLower % 10), 0);
  const { recentre, worth } = open(position);
  near(recentre.split_pct.USDT as number, 50, 0.06);
  const swap = Number(recentre.steps[1]?.match(/about ([\d.]+) USD worth of USDT into WBNB/)?.[1]);
  near(swap, worth.amount / 2, 0.06);
});

test('a centred position needs no swap, and a staked one leaves the farm first', () => {
  const centredNow = at(600, { ...centred(at(600)) });
  assert.match(open(centredNow).recentre.steps.join(' '), /No swap is needed/);
  assert.match(open(at(600, { staked: true })).recentre.steps[0] ?? '', /out of the PancakeSwap farm/);
});

test('an emptied position is closed, and unread fees are not zero', () => {
  assert.equal(describePosition(at(600, { liquidity: 0 })).status, 'closed');
  assert.equal(open(at(600, { fees: null })).fees_waiting, null);
  assert.equal(open(at(600)).fees_waiting?.USDT, 2);
});

test('the summary never claims more than was looked at', () => {
  const counts = { held: 3, looked: 3, open: 2, listed: 3, inRange: 1, outOfRange: 1 };
  assert.deepEqual(summarise(counts), { summary: '2 open positions: 1 in range, 1 out of range and earning nothing.' });
  assert.match(summarise({ ...counts, held: 0 }).summary, /has no PancakeSwap v3 positions/);
  assert.match(
    summarise({ ...counts, held: 40, looked: 40, listed: 20 }).note ?? '',
    /covers 20 of 40.*left out are closed/,
  );
  const bot = summarise({ held: 9_000, looked: 500, open: 0, listed: 20, inRange: 0, outOfRange: 0 });
  assert.match(bot.summary, /None of the 500 positions looked at is open\. The wallet holds 9000/);
  assert.match(bot.note ?? '', /8500 positions not looked at, which may be open/);
  const busy = summarise({ held: 60, looked: 60, open: 30, listed: 20, inRange: 12, outOfRange: 8 });
  assert.match(busy.summary, /30 open positions\. Of the 20 newest: 12 in range/);
  assert.match(busy.note ?? '', /10 open positions not listed/);
});
