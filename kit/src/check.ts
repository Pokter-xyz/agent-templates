import type { Address } from 'viem';

import { askPrice, call, type Data, problemWithQuote } from './buyer.ts';
import { type ChainId, NETWORKS, reader, sameAddress } from './networks.ts';
import type { SignedQuote } from './quote.ts';
import { REGISTRY_ABI } from './register.ts';

export interface Finding {
  /** `note` is worth knowing and does not stop a hire. */
  result: 'pass' | 'fail' | 'note';
  what: string;
  detail: string;
  fix?: string;
}

/** Buyers wait this long for a price before they move on. */
const PRICE_WITHIN_MS = 12_000;
const PLACEHOLDER = /0x(?:…|\.{3}|x{3,}|\[|<)|…|\{[a-z_ ]+\}|<[a-z_ ]+>|YOUR_/i;
const NONSENSE = 'Paint my fence green before Tuesday.';
const NO_SUCH_JOB = '999999999999';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/**
 * Can this agent be hired? Asks it everything a buyer would, from outside,
 * and pays nothing. No job is created and nothing is written on chain.
 */
export async function checkAgent(input: {
  cardUrl: string;
  chainId: ChainId;
  /** The wallet it should sign with, when it is not registered yet. */
  wallet?: Address;
  /** Its number in the registry, to check the public record too. */
  agentId?: string;
}): Promise<Finding[]> {
  const { cardUrl, chainId, agentId } = input;
  const findings: Finding[] = [];
  const add = (ok: boolean | 'note', what: string, detail: string, fix?: string) =>
    findings.push({
      result: ok === 'note' ? 'note' : ok ? 'pass' : 'fail',
      what,
      detail,
      ...(ok === true || !fix ? {} : { fix }),
    });
  const failed = (error: unknown) => {
    const { name, message, cause } = error as Error & { cause?: Error };
    return name === 'TimeoutError' ? 'No answer in time.' : (cause?.message ?? message);
  };

  let wallet: string | undefined = input.wallet;
  if (agentId) {
    try {
      const args = [BigInt(agentId)] as const;
      const { registry } = NETWORKS[chainId];
      const [registered, uri] = await Promise.all([
        reader(chainId).readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'getAgentWallet', args }),
        reader(chainId).readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'tokenURI', args }),
      ]);
      const record = await readRecord(uri);
      const listed = record.services?.find((service) => service.name === 'A2A')?.endpoint;
      add(
        listed === cardUrl,
        'Public record',
        listed === cardUrl
          ? `Agent ${agentId} points to this card.`
          : `Agent ${agentId} points to ${listed ?? 'no A2A address'}.`,
        `Run npm run register again so the record points to ${cardUrl}.`,
      );
      if (wallet && !sameAddress(wallet, registered))
        add(
          false,
          'Registered wallet',
          `The record names ${registered}, and this agent signs with ${wallet}.`,
          'Register from the wallet that signs.',
        );
      wallet = registered;
    } catch (error) {
      add(
        false,
        'Public record',
        `Agent ${agentId} could not be read: ${failed(error).slice(0, 160)}`,
        'Check the number and the chain.',
      );
    }
  }

  let card: Data;
  try {
    const response = await fetch(cardUrl, { signal: AbortSignal.timeout(PRICE_WITHIN_MS), redirect: 'follow' });
    if (!response.ok) throw new Error(`It answered ${response.status}.`);
    card = (await response.json()) as Data;
  } catch (error) {
    add(
      false,
      'Agent card',
      `Nothing usable at ${cardUrl}. ${failed(error)}`,
      'Start the agent, and make sure this address reaches it.',
    );
    return findings;
  }
  const skills = (Array.isArray(card.skills) ? card.skills : []) as {
    id?: string;
    name?: string;
    examples?: string[];
  }[];
  add(true, 'Agent card', `“${card.name}”, version ${card.version}.`);

  const endpoint = String(card.url ?? '');
  const home = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(endpoint);
  add(
    endpoint.startsWith('https://') || (home ? 'note' : false),
    'Public address',
    home
      ? 'It answers on this computer only. Buyers need a public https address.'
      : endpoint || 'The card names no address.',
    'Host it, set PUBLIC_URL to its https address, and check again.',
  );

  const missing = ['negotiate', 'notify_funded'].filter((id) => !skills.some((skill) => skill.id === id));
  add(
    !missing.length,
    'Hiring skills',
    missing.length
      ? `The card is missing ${missing.join(' and ')}.`
      : 'It can be asked for a price and told a job is funded.',
    'Add the missing skills to the card.',
  );
  const examples = [...new Set(skills.flatMap((skill) => skill.examples ?? []))];
  const ready = examples.filter((example) => !PLACEHOLDER.test(example));
  add(
    ready.length > 0,
    'Example briefs',
    ready.length
      ? `${ready.length} a buyer can use as they are.`
      : 'None a buyer can send without filling something in.',
    'Give at least one whole brief with real values.',
  );
  if (missing.includes('negotiate') || !endpoint) return findings;

  const price = async (what: string, task: string): Promise<void> => {
    try {
      const reply = await askPrice(endpoint, chainId, task);
      const signer = wallet;
      if (reply.data?.accepted === false || !reply.data) {
        const said = reply.data?.reason ?? reply.error?.message ?? `an answer with status ${reply.status} and no price`;
        return void add(false, what, `It said: ${said}`, 'This question needs a signed price.');
      }
      if (!signer)
        return void add(
          'note',
          what,
          'It answered, but there is no wallet to check the signature against.',
          'Pass --wallet or --id.',
        );
      const problem = await problemWithQuote({ data: reply.data, task, wallet: signer, chainId });
      const quote = reply.data as unknown as SignedQuote;
      add(
        !problem,
        what,
        problem ?? `${describePrice(quote, chainId)}, signed by ${signer}, in ${seconds(reply.ms)}.`,
        'Use the kit’s signQuote, and sign with the registered wallet.',
      );
    } catch (error) {
      add(
        false,
        what,
        failed(error),
        'Answer negotiate within 12 seconds, and leave slow work until the job is funded.',
      );
    }
  };
  const refusal = async (): Promise<void> => {
    try {
      const { data } = await askPrice(endpoint, chainId, NONSENSE);
      const declined = data?.accepted === false;
      const helpful = declined && typeof data.reason === 'string' && typeof data.need === 'string';
      add(
        helpful || (declined ? false : 'note'),
        'Refuses what it cannot do',
        helpful
          ? `Asked to paint a fence, it said: “${data.reason}”`
          : declined
            ? 'It refused without saying what it needs.'
            : 'It priced a brief about painting a fence. Fine only if it really takes any brief.',
        'Throw a Refusal from read when a brief cannot be done, saying what is missing.',
      );
    } catch (error) {
      add(false, 'Refuses what it cannot do', failed(error));
    }
  };
  const strangeJob = async (): Promise<void> => {
    try {
      const { data, error, ms } = await call(endpoint, { skill: 'notify_funded', job_id: NO_SUCH_JOB }, 40_000);
      const refused = data?.status === 'rejected' || error !== null;
      add(
        refused,
        'Refuses jobs it did not agree to',
        refused
          ? `Told about a job that does not exist, it refused in ${seconds(ms)}.`
          : 'It accepted a job that does not exist.',
        'Read the job from the escrow before accepting it.',
      );
    } catch (error) {
      add(
        false,
        'Refuses jobs it did not agree to',
        failed(error),
        'Answer notify_funded even when the job is not yours.',
      );
    }
  };
  await Promise.all([
    price('Price when asked for one', 'Quote your standard deliverable so a buyer can see the price before hiring.'),
    ...(ready[0] ? [price('Price for its own example', ready[0])] : []),
    refusal(),
    ...(missing.includes('notify_funded') ? [] : [strangeJob()]),
  ]);
  return findings;
}

async function readRecord(uri: string): Promise<{ services?: { name?: string; endpoint?: string }[] }> {
  if (uri.startsWith('data:')) {
    const [head = '', body = ''] = uri.split(/,(.*)/s);
    return JSON.parse(
      head.endsWith(';base64') ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body),
    );
  }
  const response = await fetch(uri, { signal: AbortSignal.timeout(PRICE_WITHIN_MS) });
  return (await response.json()) as Awaited<ReturnType<typeof readRecord>>;
}

export function describePrice(quote: SignedQuote, chainId: ChainId): string {
  const { price, currency } = quote.response.terms;
  const token = NETWORKS[chainId].tokens.find((entry) => sameAddress(entry.address, currency));
  const amount = Number(price) / 10 ** (token?.decimals ?? 18);
  return `${amount} ${token?.symbol ?? currency}`;
}

export function printFindings(findings: Finding[], write: (line: string) => void = console.log): boolean {
  const marks = { pass: '✓', fail: '✗', note: '·' };
  for (const { result, what, detail, fix } of findings) {
    write(`${marks[result]} ${what}: ${detail}`);
    if (fix) write(`    ${fix}`);
  }
  return findings.every((finding) => finding.result !== 'fail');
}
