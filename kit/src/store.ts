import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Hex } from 'viem';

import type { ChainId } from './networks.ts';

/** What the agent remembers about one job, so a restart never repeats or loses it. */
export interface JobRecord {
  chainId: ChainId;
  jobId: string;
  /**
   * `working`: accepted, the answer is not ready.
   * `sending`: the answer is saved and is being put on chain.
   * `delivered`: on chain. The escrow pays after the review window.
   * `refused`: nothing was delivered, and the buyer gets the money back.
   */
  state: 'working' | 'sending' | 'delivered' | 'refused';
  brief: string;
  deliverBy: number;
  reason?: string;
  need?: string;
  /** False when a later notice may try again, because the problem may have passed. */
  final?: boolean;
  /** The exact text served to the buyer. Its hash is on chain, so it never changes. */
  delivery?: string;
  hash?: Hex;
  transaction?: Hex;
  updatedAt: string;
}

/**
 * One small file per job, in a folder that must outlive a restart: buyers
 * check a delivery against the chain for as long as the job is under review.
 */
export class Store {
  readonly folder: string;
  constructor(folder: string) {
    this.folder = folder;
    mkdirSync(folder, { recursive: true });
  }

  #file(chainId: ChainId, jobId: string): string {
    if (!/^\d{1,30}$/.test(jobId)) throw new Error('A job id is a number.');
    return join(this.folder, `${chainId}-${jobId}.json`);
  }

  read(chainId: ChainId, jobId: string): JobRecord | null {
    try {
      return JSON.parse(readFileSync(this.#file(chainId, jobId), 'utf8')) as JobRecord;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Written beside the old file and then swapped in, so a crash leaves one whole file or the other. */
  write(record: Omit<JobRecord, 'updatedAt'>): JobRecord {
    const saved: JobRecord = { ...record, updatedAt: new Date().toISOString() };
    const file = this.#file(record.chainId, record.jobId);
    writeFileSync(`${file}.new`, JSON.stringify(saved, null, 2));
    renameSync(`${file}.new`, file);
    return saved;
  }

  unfinished(): JobRecord[] {
    return readdirSync(this.folder)
      .filter((name) => /^\d+-\d+\.json$/.test(name))
      .map((name) => JSON.parse(readFileSync(join(this.folder, name), 'utf8')) as JobRecord)
      .filter(
        ({ state, final, deliverBy }) =>
          state === 'working' ||
          state === 'sending' ||
          (state === 'refused' && !final && deliverBy > Date.now() / 1000),
      );
  }
}
