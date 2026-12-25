import { type Hex, keccak256, type LocalAccount, stringToHex, toBytes } from 'viem';

import { type Agent, Refusal } from './define.ts';
import { acceptJob, ESCROW_ABI, type Job, NoSuchJob, readJob } from './job.ts';
import { type ChainId, NETWORKS, reader, sender } from './networks.ts';
import { canonicalJson } from './quote.ts';
import type { JobRecord, Store } from './store.ts';

/** Waits between tries when the work or the chain fails for a reason that may pass. */
const RETRY_SECONDS = [5, 20, 60, 180, 600];
/** Waits before looking again at a job that is not there, or not paid, yet. */
const LOOK_AGAIN_SECONDS = [2, 3];
/** How long a buyer's notice waits for a quick job before it is told the work is under way. */
const ANSWER_WITHIN_MS = 25_000;
/** A job given up on can be tried again by a notice that comes this much later. */
const TRY_AGAIN_AFTER_MS = 10 * 60_000;

/** The escrow as this file uses it, so a test can stand in for the chain. */
export interface Escrow {
  read(chainId: ChainId, jobId: string): Promise<Job>;
  send(chainId: ChainId, jobId: string, hash: Hex, url: string): Promise<Hex>;
  /** Whether a transaction went through: null while nobody knows yet. */
  confirm(chainId: ChainId, transaction: Hex): Promise<boolean | null>;
}

export function escrowFor(account: LocalAccount): Escrow {
  return {
    read: readJob,
    send(chainId, jobId, hash, url) {
      return sender(chainId, account).writeContract({
        address: NETWORKS[chainId].escrow,
        abi: ESCROW_ABI,
        functionName: 'submit',
        args: [BigInt(jobId), hash, stringToHex(JSON.stringify({ deliverable_url: url }))],
      });
    },
    async confirm(chainId, transaction) {
      const receipt = await reader(chainId)
        .waitForTransactionReceipt({ hash: transaction, timeout: 45_000 })
        .catch(() => null);
      return receipt && receipt.status === 'success';
    },
  };
}

export interface DeliveryOptions {
  agent: Agent;
  account: LocalAccount;
  store: Store;
  escrow?: Escrow;
  /** Where this agent is reached: the deliveries are served under it. */
  publicUrl: string;
  log?: (line: string) => void;
  retrySeconds?: readonly number[];
  lookAgainSeconds?: readonly number[];
  answerWithinMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** The same, without keeping the program open for it. */
const atMost = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref());
const message = (error: unknown) =>
  ((error as { shortMessage?: string }).shortMessage ?? (error as Error).message ?? String(error)).slice(0, 300);

/**
 * Does funded jobs, once each.
 *
 * The answer is saved before it is sent, and the transaction is saved before
 * it is waited for. So whenever the program stops, starting it again carries
 * on from the last step instead of doing the work or paying the fee twice.
 */
export class Deliveries {
  readonly #options: Required<DeliveryOptions>;
  readonly #running = new Map<string, Promise<JobRecord>>();
  /** One transaction at a time per chain, so two jobs never use the same wallet number. */
  readonly #lines = new Map<ChainId, Promise<unknown>>();

  constructor(options: DeliveryOptions) {
    this.#options = {
      escrow: escrowFor(options.account),
      log: () => {},
      retrySeconds: RETRY_SECONDS,
      lookAgainSeconds: LOOK_AGAIN_SECONDS,
      answerWithinMs: ANSWER_WITHIN_MS,
      ...options,
    };
  }

  urlOf(chainId: ChainId, jobId: string): string {
    return `${this.#options.publicUrl.replace(/\/+$/, '')}/deliveries/${chainId}/${jobId}`;
  }

  /**
   * Take on a job a buyer says is funded. Throws a `Refusal` when this agent
   * did not agree to it. Otherwise it returns within half a minute: delivered,
   * refused, or still working.
   */
  async notice(chainId: ChainId, jobId: string): Promise<JobRecord> {
    const { agent, account, store, answerWithinMs } = this.#options;
    const key = `${chainId}-${jobId}`;
    const known = store.read(chainId, jobId);
    const mayTryAgain =
      known?.state === 'refused' &&
      known.final === false &&
      Date.now() - Date.parse(known.updatedAt) > TRY_AGAIN_AFTER_MS;
    if (known && !mayTryAgain && !this.#running.has(key) && (known.state === 'delivered' || known.state === 'refused'))
      return known;

    if (!this.#running.has(key)) {
      const job = await this.#justPaid(chainId, jobId);
      const brief = known?.brief ?? (await acceptJob({ agent, wallet: account.address, chainId, job }));
      /* A second notice may have arrived while the chain was being read. */
      if (!this.#running.has(key))
        this.#start(
          !known || mayTryAgain
            ? store.write({
                ...known,
                chainId,
                jobId,
                brief,
                deliverBy: job.deliverBy,
                /* An answer already made is sent again, never made again: its hash may be on chain. */
                state: known?.delivery ? 'sending' : 'working',
              })
            : known,
        );
    }
    const running = this.#running.get(key);
    return (await Promise.race([running, atMost(answerWithinMs)])) ?? (store.read(chainId, jobId) as JobRecord);
  }

  /**
   * The exact text delivered for a job, or null. When a transaction was sent
   * but never seen to land, the chain is asked, so a buyer who paid is never
   * told there is nothing.
   */
  async textOf(chainId: ChainId, jobId: string): Promise<string | null> {
    const { store, escrow } = this.#options;
    const record = store.read(chainId, jobId);
    if (!record?.delivery || !record.hash) return null;
    if (record.state === 'delivered') return record.delivery;
    if (!record.transaction || this.#running.has(`${chainId}-${jobId}`)) return null;
    const job = await escrow.read(chainId, jobId);
    if (job.deliverable.toLowerCase() !== record.hash.toLowerCase()) return null;
    store.write({ ...record, state: 'delivered' });
    return record.delivery;
  }

  /**
   * A job the buyer says was just paid for. The node asked may be a block or
   * two behind the buyer's, so one that looks missing or unpaid is looked at
   * again before it is refused.
   */
  async #justPaid(chainId: ChainId, jobId: string): Promise<Job> {
    const { lookAgainSeconds } = this.#options;
    const escrow = this.#options.escrow;
    for (let look = 0; ; look += 1) {
      const wait = lookAgainSeconds[look];
      try {
        const job = await escrow.read(chainId, jobId);
        if (job.status !== 'OPEN' || wait === undefined) return job;
      } catch (error) {
        if (!(error instanceof NoSuchJob) || wait === undefined) throw error;
      }
      await sleep(wait * 1000);
    }
  }

  /**
   * Carry on with whatever was unfinished when the program last stopped, and
   * with jobs it gave up on for a reason that may have passed, like a wallet
   * that had no BNB for the fee.
   */
  resume(): number {
    const { store } = this.#options;
    const unfinished = store.unfinished();
    for (const record of unfinished)
      this.#start(
        record.state === 'refused'
          ? store.write({ ...record, state: record.delivery ? 'sending' : 'working' })
          : record,
      );
    return unfinished.length;
  }

  /** Resolves when nothing is being worked on. */
  async idle(): Promise<void> {
    while (this.#running.size) await Promise.allSettled(this.#running.values());
  }

  #start(record: JobRecord): void {
    const key = `${record.chainId}-${record.jobId}`;
    if (this.#running.has(key)) return;
    const work = this.#work(record).finally(() => this.#running.delete(key));
    work.catch((error) => this.#options.log(`job ${record.jobId}: ${message(error)}`));
    this.#running.set(key, work);
  }

  async #work(first: JobRecord): Promise<JobRecord> {
    const { store, log, retrySeconds } = this.#options;
    let record = first;
    for (let attempt = 0; ; attempt += 1) {
      try {
        if (record.state === 'working') record = await this.#answer(record);
        record = await this.#send(record);
        log(`job ${record.jobId} on ${record.chainId}: delivered`);
        return record;
      } catch (error) {
        const stop = (reason: string, need: string, final: boolean) => {
          log(`job ${record.jobId} on ${record.chainId}: not delivered. ${reason}`);
          /* From what was saved last: a transaction may have gone out since `record` was read. */
          const latest = store.read(record.chainId, record.jobId) ?? record;
          return store.write({ ...latest, state: 'refused', reason, need, final });
        };
        if (error instanceof Refusal) return stop(error.message, error.need, true);
        const wait = retrySeconds[attempt];
        const outOfTime = Date.now() / 1000 + (wait ?? 0) > record.deliverBy;
        if (wait === undefined || outOfTime)
          return stop(
            `The agent could not finish: ${message(error)}`,
            'Nothing was delivered, so the money can be refunded after the deadline.',
            outOfTime,
          );
        log(`job ${record.jobId} on ${record.chainId}: ${message(error)}. Trying again in ${wait} s`);
        await sleep(wait * 1000);
        /* Whatever was saved last is where to carry on from. */
        record = store.read(record.chainId, record.jobId) ?? record;
      }
    }
  }

  /** Do the work, and save the exact text the buyer will be served. */
  async #answer(record: JobRecord): Promise<JobRecord> {
    const { agent, store } = this.#options;
    const network = NETWORKS[record.chainId];
    const content = await runAgent(agent, record.brief, record.chainId);
    const delivery = canonicalJson({
      version: 1,
      job_id: Number(record.jobId),
      chain_id: record.chainId,
      contracts: { commerce: network.escrow, router: network.router, policy: network.policy },
      response: { content: JSON.stringify(content), content_type: 'application/json' },
      metadata: { producer: agent.name, version: agent.version, generated_at: new Date().toISOString() },
    });
    return store.write({ ...record, state: 'sending', delivery, hash: keccak256(toBytes(delivery)) });
  }

  #send(record: JobRecord): Promise<JobRecord> {
    const before = this.#lines.get(record.chainId) ?? Promise.resolve();
    const mine = before.catch(() => {}).then(() => this.#sendNow(record));
    this.#lines.set(record.chainId, mine);
    return mine;
  }

  async #sendNow(record: JobRecord): Promise<JobRecord> {
    const { store, escrow } = this.#options;
    const { chainId, jobId } = record;
    const hash = record.hash as Hex;

    if (record.transaction) {
      const settled = await escrow.confirm(chainId, record.transaction);
      if (settled) return store.write({ ...record, state: 'delivered' });
    }
    /* The chain is what says whether this job still needs sending. */
    const job = await escrow.read(chainId, jobId);
    if (job.status === 'SUBMITTED' || job.status === 'COMPLETED') {
      if (job.deliverable.toLowerCase() === hash.toLowerCase()) return store.write({ ...record, state: 'delivered' });
      throw new Refusal('This job already holds a different delivery.', 'Nothing more can be sent for it.');
    }
    if (job.status !== 'FUNDED')
      throw new Refusal(`This job is ${job.status.toLowerCase()} now.`, 'Only a funded job can be delivered.');
    if (Date.now() / 1000 > job.deliverBy)
      throw new Refusal('The deadline passed before the answer was ready.', 'The money can be refunded.');

    const transaction = await escrow.send(chainId, jobId, hash, this.urlOf(chainId, jobId));
    const sent = store.write({ ...record, transaction });
    const settled = await escrow.confirm(chainId, transaction);
    if (settled) return store.write({ ...sent, state: 'delivered' });
    throw new Error(settled === false ? 'The delivery was refused by the escrow' : 'The delivery is not confirmed yet');
  }
}

/** Run an agent on a brief, inside its time limit. */
export async function runAgent(agent: Agent, brief: string, paidOn: ChainId = 97): Promise<Record<string, unknown>> {
  const limit = agent.timeLimitSeconds ?? 120;
  const stop = new AbortController();
  /* An ordinary timer, because AbortSignal.timeout lets the program end while the work still hangs. */
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`The work took longer than ${limit} seconds`));
      stop.abort();
    }, limit * 1000);
  });
  const work = async () =>
    agent.run(agent.read(brief), { bnb: reader(56), paidOn, now: new Date(), signal: stop.signal });
  const answer = await Promise.race([work(), late]).finally(() => clearTimeout(timer));
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer))
    throw new Error('run must return an object');
  /* Checked here, so a value JSON cannot hold is found before anything is sent. */
  canonicalJson(JSON.parse(JSON.stringify(answer)));
  return answer;
}
