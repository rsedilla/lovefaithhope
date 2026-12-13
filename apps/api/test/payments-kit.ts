import { crc32, deflateSync } from 'node:zlib';
import type pg from 'pg';
import type { Account } from './auth-kit.js';
import type { Family, MadeType } from './booking-kit.js';
import { loginPool } from './helpers.js';
import { at, manilaDate } from './schedule-kit.js';

// Helpers for the payment screenshot tests (ADR 0047). Synthetic pictures and synthetic families only (§1.3).

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

/** A real 1×1 PNG; `text` adds a tEXt block (the kind of block §5.24 says to remove), `pad` grows the IDAT-free tail. */
export function png(opts: { text?: string; colour?: number } = {}): Buffer {
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const pixel = deflateSync(Buffer.from([0, opts.colour ?? 0x40, 0x80, 0xc0]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...(opts.text ? [chunk('tEXt', Buffer.from(`Comment\0${opts.text}`, 'latin1'))] : []),
    chunk('IDAT', pixel),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let hourNo = 0;
const HOURS = [8, 9, 10, 11, 12, 13, 15, 16];
/** Session starts far ahead (days 20 to 27), one hour each, for this file's own therapists. */
export function farStart(): string {
  const n = hourNo;
  hourNo += 1;
  return at(manilaDate(20 + Math.floor(n / HOURS.length)), `${String(HOURS[n % HOURS.length]).padStart(2, '0')}:00`);
}

/**
 * One online appointment with one seat per family, written as the seed writes its own (consent already given).
 * Returns the appointment ID and the seat IDs in the families' order.
 */
export async function makeSeats(
  owner: pg.Pool,
  type: MadeType,
  therapistId: string,
  families: readonly Family[],
  byUserId: string,
  start = farStart(),
): Promise<{ appointmentId: string; seats: string[] }> {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const a = await c.query<{ id: string }>(
      `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
       VALUES ($1, $2, 'online', tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes'), $4) RETURNING id`,
      [type.id, therapistId, start, byUserId],
    );
    const appointmentId = a.rows[0]!.id;
    await c.query('SELECT lfh.lock_booking_clients($1::uuid[])', [families.map((f) => f.clientId)]);
    const seats: string[] = [];
    for (const f of families) {
      const s = await c.query<{ id: string }>(
        `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
         SELECT $1, $2, $3, $4, tc.id FROM lfh.telepractice_consent tc WHERE tc.client_id = $2 AND tc.booking_type_id = $5
         RETURNING id`,
        [appointmentId, f.clientId, f.guardianId, byUserId, type.id],
      );
      seats.push(s.rows[0]!.id);
    }
    await c.query('COMMIT');
    return { appointmentId, seats };
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/** Runs one statement on the app login as an office user, as the review routes do (approve / reject). */
export function asOffice<T extends pg.QueryResultRow>(office: Account, sql: string, params: unknown[]): Promise<pg.QueryResult<T>> {
  return asUser<T>(office, sql, params);
}

/** Runs one statement on the app login as any signed-in account, bypassing the API (a database-level check). */
export async function asUser<T extends pg.QueryResultRow>(account: Account, sql: string, params: unknown[]): Promise<pg.QueryResult<T>> {
  const all = await asUserSteps<T>(account, [[sql, params]]);
  return all[0]!;
}

/** Several statements in one transaction on the app login as one account (deferred checks run at the commit). */
export async function asUserSteps<T extends pg.QueryResultRow>(account: Account, steps: [string, unknown[]][]): Promise<pg.QueryResult<T>[]> {
  const pool = loginPool('lfh_app');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('app.request_id', 'test', true)", [
      account.id,
      account.role,
    ]);
    const out: pg.QueryResult<T>[] = [];
    for (const [sql, params] of steps) {
      out.push(await c.query<T>(sql, params));
    }
    await c.query('COMMIT');
    return out;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
    await pool.end();
  }
}

export interface PaymentRow {
  id: string;
  status: string;
  source: string;
  uploaded_by_user_id: string;
  method: string;
}

export async function paymentsOf(owner: pg.Pool, seatId: string): Promise<PaymentRow[]> {
  return (
    await owner.query<PaymentRow>(
      `SELECT id, status::text AS status, source::text AS source, uploaded_by_user_id, method::text AS method
       FROM lfh.payment WHERE participant_id = $1 ORDER BY created_at, id`,
      [seatId],
    )
  ).rows;
}

export async function seatStatus(owner: pg.Pool, seatId: string): Promise<string> {
  return (await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.appointment_participant WHERE id = $1', [seatId])).rows[0]!
    .status;
}
