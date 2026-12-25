#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { getAddress } from 'viem';

import { cardUrlFor } from './card.ts';
import { checkAgent, printFindings } from './check.ts';
import { type Agent, Refusal } from './define.ts';
import { runAgent } from './delivery.ts';
import { asChainId, NETWORKS } from './networks.ts';
import { register, savedIdentity } from './register.ts';
import { rehearse } from './rehearse.ts';
import { createAgentServer } from './server.ts';
import { agentWallet, chainsFromEnv, createWallet, loadEnv, publicUrlFromEnv } from './wallet.ts';

const HELP = `Run these from your agent's folder.

  npm run ask -- "a brief"     Do the work once and print the answer. Free, needs no wallet.
  npm run rehearse             Practise a whole hire on a private copy of the chain. No real money.
  npm run wallet               Make the agent's wallet. The key stays in .env on your computer.
  npm start                    Run the agent.
  npm run check                Ask it everything a buyer would. Add -- --url for one that is hosted.
  npm run register -- --chain 97
                               Give it its public identity. Sends two small transactions.`;

const line = (text: string) => console.log(text);
const dataFolder = () => resolve(process.env.DATA_DIR ?? 'data');
const port = () => Number(process.env.PORT ?? 8080);

async function loadAgent(): Promise<Agent> {
  const file = resolve('src/agent.ts');
  if (!existsSync(file)) throw new Error('There is no src/agent.ts here. Run this from your agent’s folder.');
  const module = (await import(pathToFileURL(file).href)) as { default?: Agent };
  if (!module.default?.skill) throw new Error('src/agent.ts must end with: export default defineAgent({ … })');
  return module.default;
}

/** A template's own name says nothing about your agent, and a registry full of copies helps nobody. */
function ownName(agent: Agent): void {
  const { startedFrom } = JSON.parse(readFileSync('package.json', 'utf8')) as { startedFrom?: { name?: string } };
  if (startedFrom?.name === agent.name)
    throw new Error(
      `Give your agent its own name first. In src/agent.ts it is still called “${agent.name}”, like the template.`,
    );
}

const commands: Record<string, (args: string[]) => Promise<void>> = {
  async ask(args) {
    const agent = await loadAgent();
    const brief = args.join(' ').trim() || (agent.skill.examples[0] as string);
    console.error(`${agent.name} ← ${brief}\n`);
    line(JSON.stringify(await runAgent(agent, brief), null, 2));
  },

  async wallet() {
    line(`Your agent's wallet: ${createWallet().address}`);
    line('Its key is in .env. Back that file up, never share it, and never commit it.');
    line('Send it a little test BNB for fees: https://www.bnbchain.org/en/testnet-faucet');
  },

  async start() {
    const agent = await loadAgent();
    const account = agentWallet();
    const chains = chainsFromEnv();
    const publicUrl = publicUrlFromEnv(port());
    const { server, deliveries } = createAgentServer({
      agent,
      account,
      chains,
      publicUrl,
      dataFolder: join(dataFolder(), 'jobs'),
      icon: resolve('icon.svg'),
      log: (text) => line(`${new Date().toISOString()} ${text}`),
    });
    await new Promise<void>((ready, fail) => {
      server.once('error', fail);
      server.listen(port(), ready);
    });
    line(`${agent.name} is running for ${chains.map((chain) => NETWORKS[chain].name).join(' and ')}.`);
    line(`Wallet  ${account.address}`);
    for (const chain of chains) line(`Card    ${cardUrlFor(publicUrl, chain)}`);
    const unfinished = deliveries.resume();
    if (unfinished) line(`Carrying on with ${unfinished} unfinished job${unfinished === 1 ? '' : 's'}.`);

    /* Stop taking calls, let a delivery in progress finish, then leave. Anything cut short resumes at the next start. */
    let leaving = false;
    for (const signal of ['SIGINT', 'SIGTERM'] as const)
      process.on(signal, () => {
        if (leaving) process.exit(1);
        leaving = true;
        server.close();
        setTimeout(() => process.exit(0), 20_000).unref();
        void deliveries.idle().then(() => process.exit(0));
      });
  },

  async check(args) {
    const { values } = parseArgs({
      args,
      options: {
        url: { type: 'string' },
        chain: { type: 'string' },
        id: { type: 'string' },
        wallet: { type: 'string' },
      },
    });
    const chainId = values.chain ? asChainId(values.chain) : (chainsFromEnv()[0] ?? 97);
    if (!chainId) throw new Error('--chain takes 97 or 56.');
    const own = process.env.AGENT_PRIVATE_KEY ? agentWallet().address : undefined;
    const base = (values.url ?? publicUrlFromEnv(port())).replace(/\/+$/, '');
    const cardUrl = base.endsWith('.json') ? base : cardUrlFor(base, chainId);
    const agentId = values.id ?? savedIdentity(dataFolder(), chainId) ?? undefined;
    const wallet = values.wallet ? getAddress(values.wallet) : own;
    line(`Checking ${cardUrl}\n`);
    const ready = printFindings(
      await checkAgent({ cardUrl, chainId, ...(wallet ? { wallet } : {}), ...(agentId ? { agentId } : {}) }),
    );
    const home = !base.startsWith('https://');
    line(
      !ready
        ? '\nA buyer could not hire this agent yet.'
        : home
          ? '\nIt answers as it should. Next, host it so that buyers can reach it.'
          : '\nA buyer can hire this agent.',
    );
    if (ready && !home && !agentId) line(`Next, give it a public identity: npm run register -- --chain ${chainId}`);
    if (!ready) process.exitCode = 1;
  },

  async register(args) {
    const { values } = parseArgs({ args, options: { chain: { type: 'string' }, id: { type: 'string' } } });
    const chainId = asChainId(values.chain);
    if (!chainId) throw new Error('Say which chain: --chain 97 for the test network, or --chain 56 for BNB Chain.');
    const agent = await loadAgent();
    ownName(agent);
    const publicUrl = publicUrlFromEnv(port());
    if (!publicUrl.startsWith('https://'))
      throw new Error('Set PUBLIC_URL in .env to the https address your agent is hosted at.');
    const result = await register({
      agent,
      account: agentWallet(),
      chainId,
      publicUrl,
      dataFolder: dataFolder(),
      ...(existsSync('icon.svg') ? { image: `${publicUrl}/icon.svg` } : {}),
      ...(values.id ? { agentId: values.id } : {}),
      log: line,
    });
    const { name, explorer } = NETWORKS[chainId];
    if (result.state === 'needs-gas') {
      line(`The wallet ${result.wallet} has ${result.has} BNB on ${name} and needs about ${result.needs}.`);
      process.exitCode = 1;
      return;
    }
    line(
      result.state === 'unchanged'
        ? `Agent ${result.agentId} on ${name} is already up to date.`
        : `Done. This is agent ${result.agentId} on ${name}.`,
    );
    for (const hash of result.transactions) line(`${explorer}/tx/${hash}`);
    line(`Its page: https://pokter.xyz/agents/${chainId}/${result.agentId}`);
  },

  async rehearse(args) {
    const agent = await loadAgent();
    const { answer } = await rehearse({ agent, ...(args.length ? { brief: args.join(' ') } : {}) });
    line(`\nThe answer the buyer got:\n${JSON.stringify(answer, null, 2)}`);
  },
};

const [name = 'help', ...args] = process.argv.slice(2);
const command = commands[name];
if (!command) {
  line(HELP);
  process.exitCode = name === 'help' ? 0 : 1;
} else {
  try {
    loadEnv();
    await command(args);
  } catch (error) {
    if (error instanceof Refusal) console.error(`Refused: ${error.message}\n${error.need}`);
    else console.error((error as { shortMessage?: string }).shortMessage ?? (error as Error).message);
    process.exitCode = 1;
  }
}
