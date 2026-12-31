import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { log } from '../common/logger.js';
import { createPool, inTransaction, sqlState } from '../db/pool.js';
import { tooManyAttempts } from './answers.js';
import { LOCK_TIMEOUT } from './sql.js';

// The lfh_auth login (SKILL.md §4.7, §4.9, §15.5): sign-in, sign-up, codes, sessions and the signed-in user's
// own credential changes. Injected only into the auth module; eslint refuses an import of this file from
// anywhere else. Its own pool of 2 connections (DM 4.1).

/** Returned by txOrBusy when the account row stayed locked (55P03) or the transaction deadlocked (40P01). */
export const BUSY = Symbol('auth.busy');

@Injectable()
export class AuthDb implements OnApplicationShutdown {
  private readonly pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = createPool(config.db, 'lfh_auth', 2);
  }

  /** A single statement outside a transaction (the per-request session lookup). */
  query<R extends pg.QueryResultRow>(text: string, values: readonly unknown[]): Promise<pg.QueryResult<R>> {
    return this.pool.query<R>(text, values as unknown[]);
  }

  /**
   * One transaction that starts with SET LOCAL lock_timeout = '2s' (DM 1.1). A lock timeout (55P03) or a
   * deadlock (40P01) rolls back, writes nothing, and is answered like a cool-down (429); it is not retried.
   */
  async tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const result = await this.txOrBusy(fn);
    if (result === BUSY) {
      throw tooManyAttempts(null);
    }
    return result;
  }

  /**
   * The same transaction, but a lock timeout or a deadlock is handed back as BUSY instead of thrown. For a
   * route whose answer must be the same for every email (SKILL.md §3.15; ADR 0035 Decision 2, ADR 0067): only an email
   * that has an account can meet a locked row, so "too many attempts" there would give the account away.
   * Nothing was written, and it is not retried.
   */
  async txOrBusy<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T | typeof BUSY> {
    try {
      return await inTransaction(this.pool, [LOCK_TIMEOUT], fn);
    } catch (error) {
      const state = sqlState(error);
      if (state === '55P03' || state === '40P01') {
        log('info', 'auth.busy', { sqlState: state });
        return BUSY;
      }
      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
