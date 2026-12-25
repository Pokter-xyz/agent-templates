import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import type { LocalAccount } from 'viem';

import { agentCard, cardUrlFor } from './card.ts';
import type { Agent } from './define.ts';
import { Deliveries, type Escrow } from './delivery.ts';
import { asChainId, type ChainId } from './networks.ts';
import { failure, handleRpc } from './rpc.ts';
import { Store } from './store.ts';

const MAX_BODY_BYTES = 64 * 1024;
/** More calls than any real buyer makes, and few enough that a flood costs nothing. */
const CALLS_PER_MINUTE = 300;

export interface ServeOptions {
  agent: Agent;
  account: LocalAccount;
  chains: readonly ChainId[];
  publicUrl: string;
  /** Where jobs are remembered. It must survive a restart. */
  dataFolder: string;
  /** A square picture, served at /icon.svg. */
  icon?: string;
  escrow?: Escrow;
  retrySeconds?: readonly number[];
  log?: (line: string) => void;
}

export interface AgentServer {
  server: Server;
  deliveries: Deliveries;
  store: Store;
}

const HEADERS = {
  'access-control-allow-origin': '*',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
};

function send(response: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { ...HEADERS, 'content-type': type });
  response.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The agent as a web server. It does not listen until you say where. */
export function createAgentServer(options: ServeOptions): AgentServer {
  const { agent, account, chains, publicUrl, icon, log = () => {} } = options;
  const [firstChain] = chains;
  if (!firstChain) throw new Error('Name at least one chain to be hired on.');
  const store = new Store(options.dataFolder);
  const deliveries = new Deliveries({
    agent,
    account,
    store,
    publicUrl,
    log,
    ...(options.escrow ? { escrow: options.escrow } : {}),
    ...(options.retrySeconds ? { retrySeconds: options.retrySeconds } : {}),
  });

  let calls = 0;
  let minute = 0;
  const tooMany = () => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) {
      minute = now;
      calls = 0;
    }
    calls += 1;
    return calls > CALLS_PER_MINUTE;
  };
  const chainIn = (text: string | undefined): ChainId | null => {
    const chain = asChainId(text);
    return chain !== null && chains.includes(chain) ? chain : null;
  };

  const route = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const path = new URL(request.url ?? '/', 'http://agent').pathname.replace(/(?<=.)\/$/, '');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { ...HEADERS, 'access-control-allow-headers': 'content-type' });
      response.end();
      return;
    }
    if (request.method === 'POST') {
      const chainId = chainIn(path.match(/^\/a2a\/(\d+)$/)?.[1]);
      if (!chainId) return send(response, 404, { error: 'Nothing is here. The agent card says where to call.' });
      if (tooMany()) return send(response, 429, failure(null, -32000, 'Too many calls. Try again in a minute.').body);
      const text = await readBody(request);
      if (text === null) return send(response, 413, failure(null, -32600, 'This message is too large.').body);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return send(response, 400, failure(null, -32700, 'This is not JSON.').body);
      }
      const reply = await handleRpc({ agent, account, deliveries, chains, chainId, log }, body);
      return send(response, reply.status, reply.body);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return send(response, 405, { error: 'Not allowed.' });

    if (path === '/health') return send(response, 200, { ok: true });
    if (path === '/')
      return send(response, 200, {
        name: agent.name,
        description: agent.description,
        price_usd: agent.price,
        wallet: account.address,
        cards: chains.map((chain) => cardUrlFor(publicUrl, chain)),
      });
    if (path === '/icon.svg' && icon && existsSync(icon))
      return send(response, 200, readFileSync(icon, 'utf8'), 'image/svg+xml');
    if (path === '/.well-known/agent-card.json') return send(response, 200, agentCard(agent, publicUrl, firstChain));

    const card = chainIn(path.match(/^\/(\d+)\/\.well-known\/agent-card\.json$/)?.[1]);
    if (card) return send(response, 200, agentCard(agent, publicUrl, card));

    const [, chainText, jobId] = path.match(/^\/deliveries\/(\d+)\/(\d{1,30})$/) ?? [];
    const chain = asChainId(chainText);
    if (chain && jobId) {
      /* The exact text whose hash is on chain. Sending it any other way would no longer match. */
      const text = await deliveries.textOf(chain, jobId);
      if (text) return send(response, 200, text);
      return send(response, 404, {
        error: 'Nothing has been delivered for this job.',
        state: store.read(chain, jobId)?.state ?? null,
      });
    }
    return send(response, 404, { error: 'Nothing is here.' });
  };

  const server = createServer((request, response) => {
    route(request, response).catch((error: Error) => {
      log(`call failed: ${error.message}`);
      if (!response.headersSent) send(response, 500, failure(null, -32603, 'Something went wrong here.').body);
      else response.end();
    });
  });
  server.requestTimeout = 30_000;
  return { server, deliveries, store };
}
