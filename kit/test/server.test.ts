import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

import { keccak256, toBytes } from 'viem';

import { askPrice, call, problemWithQuote } from '../src/buyer.ts';
import { checkAgent } from '../src/check.ts';
import { NETWORKS } from '../src/networks.ts';
import type { SignedQuote } from '../src/quote.ts';
import { asksOnlyForPrice } from '../src/rpc.ts';
import { type AgentServer, createAgentServer } from '../src/server.ts';
import { CHAIN, folder, fundedJob, greeter, pretendEscrow, seller, TASK } from './fixtures.ts';

let agent: AgentServer;
let base = '';
let endpoint = '';
const { escrow, state } = pretendEscrow(await fundedJob());

before(async () => {
  const options = { agent: greeter().agent, account: seller, chains: [97] as const, dataFolder: folder(), escrow };
  /* The address is only known once it listens, so listen first and build the real one on the same port. */
  const probe = createAgentServer({ ...options, publicUrl: 'http://localhost' });
  await new Promise<void>((resolve) => probe.server.listen(0, '127.0.0.1', resolve));
  const { port } = probe.server.address() as AddressInfo;
  await new Promise((resolve) => probe.server.close(resolve));
  base = `http://localhost:${port}`;
  agent = createAgentServer({ ...options, publicUrl: base });
  await new Promise<void>((resolve) => agent.server.listen(port, '127.0.0.1', resolve));
  endpoint = `${base}/a2a/97`;
});
after(() => {
  agent.server.close();
  agent.server.closeAllConnections();
});

const get = (path: string) => fetch(base + path);
const post = (body: string, path = '/a2a/97') => fetch(base + path, { method: 'POST', body });

test('the card says what the agent does and where to call it', async () => {
  const card = (await (await get('/97/.well-known/agent-card.json')).json()) as {
    url: string;
    skills: { id: string }[];
  };
  assert.equal(card.url, endpoint);
  assert.deepEqual(
    card.skills.map((skill) => skill.id),
    ['negotiate', 'notify_funded', 'greet'],
  );
  assert.equal((await get('/56/.well-known/agent-card.json')).status, 404);
  assert.deepEqual(await (await get('/.well-known/agent-card.json')).json(), card);
});

test('a brief gets a price a buyer can fund, in the token it asked for', async () => {
  const usdt = NETWORKS[97].tokens[1]!;
  const { data } = await askPrice(endpoint, 97, `${TASK} `, {
    preferred_currency: { chain_id: 97, token: usdt.address },
  });
  assert.equal(await problemWithQuote({ data: data!, task: `${TASK} `, wallet: seller.address, chainId: CHAIN }), null);
  assert.equal((data as unknown as SignedQuote).response.terms.currency, usdt.address);
});

test('a brief it cannot do is refused before anyone pays', async () => {
  const { data } = await askPrice(endpoint, 97, 'Paint my fence');
  assert.deepEqual([data?.accepted, data?.reason, data?.need], [false, 'Nobody to greet.', 'Name a wallet.']);
  const long = await askPrice(endpoint, 97, `${TASK} ${'x'.repeat(2_000)}`);
  assert.equal(long.data?.reason, 'This brief is too long.');
});

test('asking only for the price gets one', async () => {
  const { data } = await askPrice(
    endpoint,
    97,
    'Quote your standard deliverable so a buyer can see the price before hiring.',
  );
  assert.equal((data as unknown as SignedQuote).response.accepted, true);
  for (const text of [
    '',
    'Price?',
    'What’s your price?',
    'How much do you charge?',
    'How much for a check?',
    'Give me a quote please.',
  ])
    assert.equal(asksOnlyForPrice(text), true, text);
});

test('a job that begins like a price question is still checked before it is priced', async () => {
  const jobs = [
    'How much would I lose swapping my slisBNB?',
    'How much does it cost to move 100 USDT?',
    'Quote me the best yield for my USDT.',
    'Price of CAKE next week',
    `Price ${TASK}`,
    'Paint my fence',
  ];
  for (const text of jobs) assert.equal(asksOnlyForPrice(text), false, text);
  const { data } = await askPrice(endpoint, 97, 'How much would I lose if I did nothing?');
  assert.equal(data?.accepted, false);
});

test('it is priced on a chain it works on, or not at all', async () => {
  const mainnet = await askPrice(endpoint, 56, TASK);
  assert.equal(mainnet.data?.accepted, false);
  const either = await askPrice(endpoint, 56, TASK, { escrow_chains: [56, 97] });
  assert.equal(either.data?.chain_id, 97);
});

test('the work skill, called for free, only says whether it can be done', async () => {
  const can = await call(endpoint, { skill: 'greet', task_description: TASK });
  assert.deepEqual([can.data?.can_answer, can.data?.price_usd], [true, '0.1']);
  assert.doesNotMatch(JSON.stringify(can.data), /hello/);
  const cannot = await call(endpoint, { skill: 'greet', task_description: 'Paint my fence' });
  assert.equal(cannot.data?.can_answer, false);
});

test('a funded job is done, and the answer served matches the chain', async () => {
  assert.equal((await get('/deliveries/97/7')).status, 404);
  const { data } = await call(endpoint, { skill: 'notify_funded', job_id: 7 });
  assert.deepEqual([data?.status, data?.delivered], ['accepted', true]);
  const text = await (await fetch(data?.deliverable_url as string)).text();
  assert.equal(keccak256(toBytes(text)), state.job.deliverable);
});

test('strange calls get a plain answer and change nothing', async () => {
  const code = async (response: Response) => ((await response.json()) as { error: { code: number } }).error.code;
  assert.equal(await code(await post('{')), -32700);
  assert.equal(await code(await post('{"jsonrpc":"2.0","id":1,"method":"tasks/get"}')), -32601);
  assert.equal(await code(await post('null')), -32601);
  assert.equal((await post('x'.repeat(70_000))).status, 413);
  assert.equal((await post('{}', '/a2a/56')).status, 404);
  assert.equal((await get('/deliveries/97/..%2f..%2f.env')).status, 404);
  assert.equal((await call(endpoint, { skill: 'drop_tables' })).error?.code, -32601);
  assert.equal((await call(endpoint, { skill: 'notify_funded', job_id: '../7' })).data?.accepted, false);
});

test('the hire check passes this agent, and says what is wrong with a broken one', async () => {
  const cardUrl = `${base}/97/.well-known/agent-card.json`;
  state.job = { ...state.job, status: 'OPEN' };
  const findings = await checkAgent({ cardUrl, chainId: 97, wallet: seller.address });
  assert.deepEqual(
    findings.filter(({ result }) => result !== 'pass').map(({ what }) => what),
    ['Public address'],
  );
  const wrongWallet = await checkAgent({ cardUrl, chainId: 97, wallet: NETWORKS[97].router });
  const failed = wrongWallet.filter(({ result }) => result === 'fail');
  assert.equal(failed.length, 2);
  assert.ok(failed.every(({ detail }) => detail.includes('not signed by the agent’s wallet')));
  const nothing = await checkAgent({ cardUrl: `${base}/nowhere.json`, chainId: 97 });
  assert.deepEqual(
    nothing.map(({ what, result }) => [what, result]),
    [['Agent card', 'fail']],
  );
});
