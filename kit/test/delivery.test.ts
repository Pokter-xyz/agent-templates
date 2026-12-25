import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keccak256, toBytes } from 'viem';

import type { Agent } from '../src/define.ts';
import { Refusal } from '../src/define.ts';
import { Deliveries, type Escrow } from '../src/delivery.ts';
import { NoSuchJob } from '../src/job.ts';
import { Store } from '../src/store.ts';
import { CHAIN, folder, fundedJob, greeter, pretendEscrow, seller } from './fixtures.ts';

const start = (agent: Agent, escrow: Escrow, where = folder(), over = {}) => {
  const store = new Store(where);
  const publicUrl = 'https://agent.example';
  return {
    store,
    where,
    deliveries: new Deliveries({
      agent,
      account: seller,
      store,
      escrow,
      publicUrl,
      retrySeconds: [0, 0],
      lookAgainSeconds: [0, 0],
      ...over,
    }),
  };
};

test('a job is done, saved and sent once, however often the buyer asks', async () => {
  const { agent, made } = greeter();
  const { escrow, state } = pretendEscrow(await fundedJob());
  const { deliveries } = start(agent, escrow);
  const records = await Promise.all([1, 2, 3].map(() => deliveries.notice(CHAIN, '7')));
  records.push(await deliveries.notice(CHAIN, '7'));
  assert.deepEqual([...new Set(records.map((record) => record.state))], ['delivered']);
  assert.equal(made.runs, 1);
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0]?.url, 'https://agent.example/deliveries/97/7');
});

test('the text served is the text whose hash went on chain', async () => {
  const { escrow, state } = pretendEscrow(await fundedJob());
  const { deliveries } = start(greeter().agent, escrow);
  await deliveries.notice(CHAIN, '7');
  const text = (await deliveries.textOf(CHAIN, '7')) as string;
  assert.equal(keccak256(toBytes(text)), state.job.deliverable);
  const { job_id, response } = JSON.parse(text);
  assert.equal(job_id, 7);
  assert.deepEqual(JSON.parse(response.content), { greeting: 'hello' });
});

test('a refusal while working delivers nothing, and is not tried again', async () => {
  const { agent, made } = greeter(async () => {
    throw new Refusal('This wallet is asleep.', 'Try another.');
  });
  const { escrow, state } = pretendEscrow(await fundedJob());
  const { deliveries } = start(agent, escrow);
  const record = await deliveries.notice(CHAIN, '7');
  assert.deepEqual([record.state, record.reason, record.need], ['refused', 'This wallet is asleep.', 'Try another.']);
  await deliveries.notice(CHAIN, '7');
  assert.equal(made.runs, 1);
  assert.equal(state.sent.length, 0);
});

test('an error is never delivered as an answer: the work is tried again', async () => {
  let tries = 0;
  const { agent } = greeter(async () => {
    tries += 1;
    if (tries < 3) throw new Error('node is down');
    return { greeting: 'finally' };
  });
  const { escrow, state } = pretendEscrow(await fundedJob());
  const { deliveries } = start(agent, escrow);
  assert.equal((await deliveries.notice(CHAIN, '7')).state, 'delivered');
  assert.equal(tries, 3);
  assert.equal(state.sent.length, 1);
});

test('work that never finishes is stopped at its time limit', async () => {
  const { agent } = greeter(() => new Promise(() => {}));
  const { escrow, state } = pretendEscrow(await fundedJob());
  const { deliveries } = start(agent, escrow, folder(), { retrySeconds: [] });
  const record = await deliveries.notice(CHAIN, '7');
  assert.equal(record.state, 'refused');
  assert.match(record.reason ?? '', /longer than 1 seconds/);
  assert.equal(state.sent.length, 0);
});

test('a slow job answers the buyer in time and finishes on its own', async () => {
  const { agent } = greeter(() => new Promise((resolve) => setTimeout(() => resolve({ greeting: 'late' }), 60)));
  const { escrow } = pretendEscrow(await fundedJob());
  const { deliveries } = start(agent, escrow, folder(), { answerWithinMs: 10 });
  assert.equal((await deliveries.notice(CHAIN, '7')).state, 'working');
  await deliveries.idle();
  assert.equal((await deliveries.notice(CHAIN, '7')).state, 'delivered');
});

test('after a restart the saved answer is sent, not made again', async () => {
  const { agent, made } = greeter();
  const { escrow, state } = pretendEscrow(await fundedJob());
  const broken: Escrow = { ...escrow, send: () => Promise.reject(new Error('no gas')) };
  const first = start(agent, broken, folder(), { retrySeconds: [] });
  await first.deliveries.notice(CHAIN, '7');
  const saved = first.store.read(CHAIN, '7');
  assert.equal(saved?.state, 'refused');

  const second = start(agent, escrow, first.where);
  assert.equal(second.deliveries.resume(), 1);
  await second.deliveries.idle();
  assert.equal(second.store.read(CHAIN, '7')?.state, 'delivered');
  assert.equal(made.runs, 1);
  assert.equal(state.job.deliverable, saved?.hash);
});

test('a transaction that lands unseen is not sent twice', async () => {
  const { escrow, state } = pretendEscrow(await fundedJob());
  state.confirmations = [null];
  const { deliveries } = start(greeter().agent, escrow);
  assert.equal((await deliveries.notice(CHAIN, '7')).state, 'delivered');
  assert.equal(state.sent.length, 1);
});

test('a buyer still gets an answer that landed after the agent gave up on it', async () => {
  const { escrow, state } = pretendEscrow(await fundedJob());
  state.confirmations = [null];
  state.lands = false;
  const { deliveries, store } = start(greeter().agent, escrow, folder(), { retrySeconds: [] });
  assert.equal((await deliveries.notice(CHAIN, '7')).state, 'refused');
  assert.equal(await deliveries.textOf(CHAIN, '7'), null);
  state.job = { ...state.job, status: 'SUBMITTED', deliverable: state.sent[0]!.hash };
  assert.match((await deliveries.textOf(CHAIN, '7')) ?? '', /hello/);
  assert.equal(store.read(CHAIN, '7')?.state, 'delivered');
});

test('two jobs never send at the same moment', async () => {
  const { escrow, state } = pretendEscrow(await fundedJob());
  const each: Escrow = {
    ...escrow,
    read: async () => fundedJob(),
  };
  const { deliveries } = start(greeter().agent, each);
  await Promise.all(['1', '2', '3'].map((id) => deliveries.notice(CHAIN, id)));
  assert.equal(state.sent.length, 3);
  assert.equal(state.mostAtOnce, 1);
});

test('nothing is sent once the deadline is too close', async () => {
  const job = await fundedJob();
  const { escrow, state } = pretendEscrow(job);
  const { agent } = greeter(async () => {
    state.job = { ...job, deliverBy: 1 };
    return { greeting: 'too late' };
  });
  const record = await start(agent, escrow).deliveries.notice(CHAIN, '7');
  assert.match(record.reason ?? '', /deadline passed/);
  assert.equal(state.sent.length, 0);
});

test('a job the node has not caught up with is looked at again', async () => {
  const job = await fundedJob();
  const { escrow, state } = pretendEscrow(job);
  let looks = 0;
  const behind: Escrow = {
    ...escrow,
    read: async (chainId, id) => {
      looks += 1;
      if (looks === 1) throw new NoSuchJob(`There is no job ${id}.`);
      return looks === 2 ? { ...job, status: 'OPEN' } : escrow.read(chainId, id);
    },
  };
  assert.equal((await start(greeter().agent, behind).deliveries.notice(CHAIN, '7')).state, 'delivered');
  assert.equal(state.sent.length, 1);

  const never: Escrow = { ...escrow, read: () => Promise.reject(new NoSuchJob('There is no job 7.')) };
  await assert.rejects(start(greeter().agent, never).deliveries.notice(CHAIN, '7'), /There is no job 7/);
  const unpaid: Escrow = { ...escrow, read: async () => ({ ...job, status: 'OPEN' }) };
  await assert.rejects(start(greeter().agent, unpaid).deliveries.notice(CHAIN, '7'), /open, not funded/);
});

test('a job refused for good is not taken up again after a restart', async () => {
  const { escrow } = pretendEscrow(await fundedJob());
  const { agent } = greeter(() => Promise.reject(new Refusal('There is no such wallet.', 'Send another one.')));
  const first = start(agent, escrow);
  assert.equal((await first.deliveries.notice(CHAIN, '7')).final, true);
  assert.equal(start(agent, escrow, first.where).deliveries.resume(), 0);
});
