import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import {
  type Address,
  createTestClient,
  decodeFunctionData,
  encodeAbiParameters,
  erc20Abi,
  formatUnits,
  type Hex,
  hexToString,
  http,
  keccak256,
  type LocalAccount,
  parseAbi,
  parseEther,
  parseEventLogs,
  publicActions,
  toBytes,
  toHex,
  walletActions,
} from 'viem';
import { generatePrivateKey, nonceManager, privateKeyToAccount } from 'viem/accounts';

import { askPrice, call, jobDescription, problemWithQuote } from './buyer.ts';
import { cardUrlFor, endpointFor } from './card.ts';
import type { Agent } from './define.ts';
import { ESCROW_ABI, readJob } from './job.ts';
import { NETWORKS } from './networks.ts';
import type { SignedQuote } from './quote.ts';
import { register } from './register.ts';
import { createAgentServer } from './server.ts';

const HIRE_ABI = parseAbi([
  'function createJobWithToken(address provider, address evaluator, uint256 expiredAt, string description, address hook, address paymentToken) returns (uint256)',
  'function setBudget(uint256 jobId, uint256 amount, bytes optParams)',
  'function fund(uint256 jobId, uint256 expectedBudget, bytes optParams)',
  'event JobCreated(uint256 indexed jobId, address indexed client, address indexed provider, address evaluator, uint256 expiredAt, address hook)',
]);
const ROUTER_ABI = parseAbi([
  'function registerJob(uint256 jobId, address policy)',
  'function settle(uint256 jobId, bytes evidence)',
]);
const CHAIN = 97;
const REVIEW_SECONDS = 15 * 60;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const connect = (url: string) =>
  createTestClient({
    chain: NETWORKS[CHAIN].chain,
    mode: 'anvil',
    transport: http(url, { timeout: 60_000 }),
    pollingInterval: 100,
  })
    .extend(publicActions)
    .extend(walletActions);
type Chain = ReturnType<typeof connect>;

/** A private copy of BNB Testnet on this computer. Nothing done to it reaches the real one. */
async function privateChain(): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const [source] = NETWORKS[CHAIN].nodes;
  const env = { ...process.env, PATH: `${process.env.PATH}${delimiter}${join(homedir(), '.foundry', 'bin')}` };
  const args = [
    '--fork-url',
    source as string,
    '--port',
    String(port),
    '--chain-id',
    String(CHAIN),
    '--hardfork',
    'cancun',
    '--accounts',
    '1',
    '--no-rate-limit',
    '--silent',
  ];
  const anvil: ChildProcess = spawn('anvil', args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let trouble = '';
  let gone: Error | null = null;
  anvil.stderr?.on('data', (chunk) => {
    trouble += chunk;
  });
  anvil.once('error', (error: NodeJS.ErrnoException) => {
    gone =
      error.code === 'ENOENT'
        ? new Error('The rehearsal needs anvil, which comes with Foundry: https://getfoundry.sh')
        : error;
  });
  anvil.once('exit', (code) => {
    gone ??= new Error(`The private chain stopped (${code}). ${trouble.trim().split('\n').at(-1) ?? ''}`);
  });
  /* However this program ends, the copy ends with it. */
  const stop = () => void anvil.kill();
  const leave = () => process.exit(1);
  process.once('exit', stop);
  process.once('SIGINT', leave);
  process.once('SIGTERM', leave);
  const url = `http://127.0.0.1:${port}`;
  for (let tries = 0; tries < 150; tries += 1) {
    if (gone) throw gone;
    const up = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}',
    })
      .then((response) => response.ok)
      .catch(() => false);
    if (up)
      return {
        url,
        stop() {
          for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, leave);
          process.off('exit', stop);
          stop();
        },
      };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  stop();
  throw new Error('The private chain did not start in 30 seconds. The public node it copies may be busy; try again.');
}

export interface Rehearsal {
  jobId: string;
  agentId: string;
  answer: unknown;
  paid: string;
}

/**
 * A whole hire, from price to payday, with made-up wallets on a private copy
 * of BNB Testnet. The contracts are the real ones, the agent is called over
 * HTTP as a buyer would, and no real money or key is involved.
 */
export async function rehearse(input: {
  agent: Agent;
  brief?: string;
  log?: (line: string) => void;
}): Promise<Rehearsal> {
  const { agent, log = console.log } = input;
  const brief = input.brief ?? (agent.skill.examples[0] as string);
  const network = NETWORKS[CHAIN];
  const [token] = network.tokens;
  const folder = mkdtempSync(join(tmpdir(), 'agent-rehearsal-'));
  const before = process.env.RPC_97;

  log('Copying BNB Testnet to this computer. A rehearsal takes about a minute…');
  const copy = await privateChain();
  process.env.RPC_97 = copy.url;
  const chain = connect(copy.url);
  const seller: LocalAccount = privateKeyToAccount(generatePrivateKey());
  const buyer = privateKeyToAccount(generatePrivateKey(), { nonceManager });
  const port = await freePort();
  const publicUrl = `http://localhost:${port}`;
  const { server, deliveries, store } = createAgentServer({
    agent,
    account: seller,
    chains: [CHAIN],
    publicUrl,
    dataFolder: folder,
    log: () => {},
  });

  const balance = (owner: Address) =>
    chain.readContract({ address: token.address, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
  const sure = async (what: string, sent: Promise<Hex>) => {
    const receipt = await chain.waitForTransactionReceipt({ hash: await sent });
    if (receipt.status !== 'success') throw new Error(`${what} was refused by the contract.`);
    return receipt;
  };

  try {
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    await Promise.all([seller, buyer].map(({ address }) => chain.setBalance({ address, value: parseEther('1') })));

    const card = (await (await fetch(cardUrlFor(publicUrl, CHAIN))).json()) as { url: string };
    if (card.url !== endpointFor(publicUrl, CHAIN)) throw new Error('The card names a different address.');
    const { data, ms } = await askPrice(card.url, CHAIN, brief);
    if (!data || data.accepted === false) throw new Error(`No price: ${data?.reason ?? 'the agent did not answer'}`);
    const problem = await problemWithQuote({ data, task: brief, wallet: seller.address, chainId: CHAIN });
    if (problem) throw new Error(problem);
    const quote = data as unknown as SignedQuote;
    const price = BigInt(quote.response.terms.price);
    log(`✓ Signed a price of ${formatUnits(price, token.decimals)} ${token.symbol} in ${ms} ms`);

    /* The seller's identity and the buyer's job do not depend on each other. */
    const registering = register({ agent, account: seller, chainId: CHAIN, publicUrl, dataFolder: folder });
    registering.catch(() => {});
    const buy = { account: buyer, chain: network.chain } as const;
    const [now] = await Promise.all([
      chain.getBlock().then((block) => block.timestamp),
      giveTokens(chain, token.address, buyer.address, price),
    ]);
    const created = await sure(
      'Creating the job',
      chain.writeContract({
        ...buy,
        address: network.escrow,
        abi: HIRE_ABI,
        functionName: 'createJobWithToken',
        args: [
          seller.address,
          network.router,
          now + BigInt(REVIEW_SECONDS + 3_600),
          jobDescription(quote),
          network.router,
          token.address,
        ],
      }),
    );
    const [event] = parseEventLogs({ abi: HIRE_ABI, eventName: 'JobCreated', logs: created.logs });
    if (!event) throw new Error('The job has no number.');
    const { jobId } = event.args;
    const escrow = { ...buy, address: network.escrow, abi: HIRE_ABI } as const;
    const router = { ...buy, address: network.router, abi: ROUTER_ABI } as const;
    await Promise.all([
      sure(
        'Naming the review rules',
        chain.writeContract({ ...router, functionName: 'registerJob', args: [jobId, network.policy] }),
      ),
      sure(
        'Setting the budget',
        chain.writeContract({ ...escrow, functionName: 'setBudget', args: [jobId, price, '0x'] }),
      ),
      sure(
        'Allowing the payment',
        chain.writeContract({
          ...buy,
          address: token.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: [network.escrow, price],
        }),
      ),
    ]);
    await sure('Funding', chain.writeContract({ ...escrow, functionName: 'fund', args: [jobId, price, '0x'] }));
    const identity = await registering;
    if (identity.state === 'needs-gas') throw new Error('The practice wallet has no gas.');
    log(`✓ Registered as agent ${identity.agentId}`);
    log(`✓ Job ${jobId} funded, with the money held in escrow`);

    const told = await call(card.url, { skill: 'notify_funded', job_id: jobId.toString() }, 40_000);
    if (told.data?.accepted !== true)
      throw new Error(`The agent refused the job: ${told.data?.reason ?? told.error?.message}`);
    await deliveries.idle();
    const job = await readJob(CHAIN, jobId.toString());
    if (job.status !== 'SUBMITTED') throw new Error(`Nothing was delivered. The job is ${job.status.toLowerCase()}.`);
    const sent = store.read(CHAIN, jobId.toString())?.transaction;
    if (!sent) throw new Error('The delivery has no transaction.');
    const text = await (await fetch(await urlInTransaction(chain, sent))).text();
    if (keccak256(toBytes(text)) !== job.deliverable)
      throw new Error('The answer served does not match the hash on chain.');
    const answer = JSON.parse((JSON.parse(text) as { response: { content: string } }).response.content) as unknown;
    log('✓ Answer delivered, and it matches the hash on chain');

    await chain.increaseTime({ seconds: REVIEW_SECONDS + 60 });
    await chain.mine({ blocks: 1 });
    const had = await balance(seller.address);
    await sure('Settling', chain.writeContract({ ...router, functionName: 'settle', args: [jobId, '0x'] }));
    const earned = (await balance(seller.address)) - had;
    const paid = `${formatUnits(earned, token.decimals)} ${token.symbol}`;
    if (earned <= 0n) throw new Error('The review window passed and the agent was not paid.');
    log(`✓ Review window passed, and the agent was paid ${paid}`);
    return { jobId: jobId.toString(), agentId: identity.agentId, answer, paid };
  } finally {
    server.close();
    server.closeAllConnections();
    copy.stop();
    if (before === undefined) delete process.env.RPC_97;
    else process.env.RPC_97 = before;
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Write a balance straight into the token's storage. Only a private copy allows it. */
async function giveTokens(chain: Chain, token: Address, owner: Address, amount: bigint): Promise<void> {
  for (const mapping of [51n, 0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n]) {
    const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [owner, mapping]));
    const old = await chain.getStorageAt({ address: token, slot });
    await chain.setStorageAt({ address: token, index: slot, value: toHex(amount, { size: 32 }) });
    const has = await chain.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
    if (has === amount) return;
    await chain.setStorageAt({ address: token, index: slot, value: old ?? toHex(0, { size: 32 }) });
  }
  throw new Error('The practice buyer could not be given test money.');
}

/** Where a delivery says its answer is, read from the transaction as a buyer would. */
async function urlInTransaction(chain: Chain, hash: Hex): Promise<string> {
  const { input } = await chain.getTransaction({ hash });
  const { args } = decodeFunctionData({ abi: ESCROW_ABI, data: input });
  return (JSON.parse(hexToString(args?.[2] as Hex)) as { deliverable_url: string }).deliverable_url;
}
