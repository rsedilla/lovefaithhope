import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { type Pool, createPool } from '../db/pool.js';

// The lfh_worker login (SKILL.md §4.7, §4.9, §15.5): the outbox worker. Injected only into the notifications
// module; eslint refuses an import of this file from anywhere else. Its own pool of 2 connections (DM 4.1).
// The pool is made on first use, so an API that runs no worker (MAIL_TRANSPORT=memory, ADR 0038 Decision 1; LFH_OUTBOX_WORKER=off, ADR 0073)
// never opens a connection on this login and needs no worker password.
@Injectable()
export class WorkerDb {
  private made: Pool | null = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get pool(): Pool {
    this.made ??= createPool(this.config.db, 'lfh_worker', 2);
    return this.made;
  }

  /** Whether a pool was ever made: false for an API that runs no worker. */
  get opened(): boolean {
    return this.made !== null;
  }

  /** Closed by the outbox runner, after its last pass has ended (not by a shutdown hook of its own). */
  async end(): Promise<void> {
    const pool = this.made;
    this.made = null;
    await pool?.end();
  }
}
