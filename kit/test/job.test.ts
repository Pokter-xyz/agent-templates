import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Refusal } from '../src/define.ts';
import { acceptJob, type Job } from '../src/job.ts';
import { NETWORKS } from '../src/networks.ts';
import { buyer, CHAIN, fundedJob, greeter, seller, stranger, TASK } from './fixtures.ts';

const { agent } = greeter();
const accept = (job: Job, now?: number) =>
  acceptJob({ agent, wallet: seller.address, chainId: CHAIN, job, ...(now ? { now } : {}) });
const refused = (job: Job, reason: RegExp, now?: number) =>
  assert.rejects(
    accept(job, now),
    (error) => error instanceof Refusal && reason.test(error.message) && error.need !== '',
  );

test('a funded job that carries this agent’s price is accepted', async () => {
  assert.equal(await accept(await fundedJob()), TASK);
});

test('so is a Pokter envelope with the same price inside', async () => {
  const job = await fundedJob();
  const { negotiation_hash, provider_sig } = JSON.parse(job.description);
  const quote = { negotiationHash: negotiation_hash, providerSignature: provider_sig };
  const description = JSON.stringify({ protocol: 'pokter-job', version: 1, task: TASK, quote });
  assert.equal(await accept({ ...job, description }), TASK);
  await refused({ ...job, description, budget: job.budget - 1n }, /less than the agreed price/);
});

test('jobs that are not this agent’s to do are refused', async () => {
  await refused(await fundedJob({ provider: stranger.address }), /names another agent/);
  await refused(await fundedJob({ status: 'OPEN' }), /open, not funded/);
  await refused(await fundedJob({ status: 'COMPLETED' }), /completed, not funded/);
  await refused(await fundedJob({ deliverBy: Math.floor(Date.now() / 1000) - 1 }), /deadline is too close/);
});

test('a buyer cannot be the judge of the work', async () => {
  await refused(await fundedJob({ evaluator: buyer.address }), /not settled by the escrow/);
  await refused(await fundedJob({ hook: buyer.address }), /not settled by the escrow/);
});

test('a job without a price this wallet signed is refused', async () => {
  await refused(await fundedJob({ description: 'Greet 0x1' }), /carries no brief/);
  await refused(await fundedJob({ description: JSON.stringify({ task: TASK }) }), /no price signed/);
  await refused(await fundedJob({}, stranger), /no price signed/);
});

test('terms changed after signing are refused', async () => {
  const job = await fundedJob();
  const change = (over: object) => ({
    ...job,
    description: JSON.stringify({ ...JSON.parse(job.description), ...over }),
  });
  await refused(change({ price: '1' }), /not the ones this agent signed/);
  await refused(change({ task: 'Greet 0x2 instead' }), /not the ones this agent signed/);
  await refused({ ...job, budget: 1n }, /less than the agreed price/);
  await refused({ ...job, token: NETWORKS[CHAIN].tokens[1]!.address }, /different token/);
  await refused({ ...job, token: stranger.address }, /does not take/);
});

test('a price signed for one network does not buy work on another', async () => {
  const job = await fundedJob();
  const { router, tokens } = NETWORKS[56];
  await assert.rejects(
    acceptJob({
      agent,
      wallet: seller.address,
      chainId: 56,
      job: { ...job, evaluator: router, hook: router, token: tokens[0].address },
    }),
    /another network/,
  );
});

test('a brief the agent cannot do is refused even when it is paid for', async () => {
  await refused(await fundedJob({}, seller, 'Greet nobody'), /Nobody to greet/);
});
