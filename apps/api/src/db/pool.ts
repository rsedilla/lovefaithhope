import pg from 'pg';
import { log } from '../common/logger.js';
import type { DbSettings } from '../config/config.js';

// One small pg pool per database login (SKILL.md §4.7-4.9, ADR 0001 §4.4). The login name is fixed in code;
// only its password comes from the server env. Parameterized SQL only (§2.2, §15.2; lint enforces it).

export type Login = 'lfh_app' | 'lfh_auth' | 'lfh_worker';

/** The pool type, for a module that holds a pool without importing pg itself. */
export type Pool = pg.Pool;

/** What a query function needs: a pool or a client inside a transaction. */
export interface Queryable {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<pg.QueryResult<R>>;
}

function passwordFor(settings: DbSettings, login: Login): string {
  if (login === 'lfh_app') {
    return settings.appPassword;
  }
  if (login === 'lfh_auth') {
    return settings.authPassword;
  }
  if (settings.workerPassword === null) {
    // Names the variable, never a value (config.ts rule).
    throw new Error('DB_WORKER_PASSWORD is not set');
  }
  return settings.workerPassword;
}

export function createPool(settings: DbSettings, login: Login, max: number): pg.Pool {
  const pool = new pg.Pool({
    host: settings.host,
    port: settings.port,
    database: settings.database,
    user: login,
    password: passwordFor(settings, login),
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: `lfh-api-${login}`,
    // Each statement gets at most 10 s; a stuck query must not hold a connection of a 2-connection pool.
    statement_timeout: 10_000,
  });
  // An idle client that loses its connection emits here. Only the SQLSTATE and login: a message can quote SQL.
  pool.on('error', (error: Error & { code?: string }) => {
    log('error', 'db.pool_error', { login, code: typeof error.code === 'string' ? error.code : 'unknown' });
  });
  return pool;
}

/** Runs fn in one transaction on one client. Rolls back on any error; a client that can't roll back is dropped. */
export async function inTransaction<T>(
  pool: pg.Pool,
  first: readonly string[],
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    for (const statement of first) {
      await client.query(statement);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

/** The SQLSTATE of a pg error, or undefined. */
export function sqlState(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}
