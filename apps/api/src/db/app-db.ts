import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { createPool, inTransaction } from './pool.js';

// The lfh_app login: request handlers of a signed-in, active user (SKILL.md §4.7). Every transaction sets
// the actor first: app.user_id, app.role and app.request_id, transaction-local (§4.11, §11.10). The database
// derives the role again from app_user and refuses a mismatch (§4.12, LF902).

export type HumanRole = 'parent' | 'therapist' | 'coordinator' | 'admin';

export interface Actor {
  readonly userId: string;
  readonly role: HumanRole;
}

const SET_ACTOR =
  "SELECT set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('app.request_id', $3, true)";

@Injectable()
export class AppDb implements OnApplicationShutdown {
  private readonly pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = createPool(config.db, 'lfh_app', 5);
  }

  /** One transaction as this actor. */
  asActor<T>(actor: Actor, requestId: string, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, [], async (client) => {
      await client.query(SET_ACTOR, [actor.userId, actor.role, requestId]);
      return fn(client);
    });
  }

  /** Health check (§11.8): the API can reach the database. Reads nothing. */
  async ping(): Promise<boolean> {
    try {
      const r = await this.pool.query<{ ok: number }>('SELECT 1 AS ok');
      return r.rows[0]?.ok === 1;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

@Global()
@Module({ providers: [AppDb], exports: [AppDb] })
export class AppDbModule {}
