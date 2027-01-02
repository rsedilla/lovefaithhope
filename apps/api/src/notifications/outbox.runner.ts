import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { log } from '../common/logger.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { sqlState } from '../db/pool.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { OutboxWorker, SENT_KINDS } from './outbox.worker.js';
import { WorkerDb } from './worker-db.js';

// Runs the outbox worker inside the API process (ADR 0005 §8; ADR 0038 Decision 1): code emails and, since ADR 0046
// step (a), booking emails. It starts only when MAIL_TRANSPORT is smtp and LFH_OUTBOX_WORKER is not off (the preview
// copy, ADR 0073). Otherwise it sends nothing and leaves the rows queued; the API says so once at start-up.

/** Seconds between passes: a queued code, or a due booking email, goes out within about this long. */
export const POLL_SECONDS = 10;
/** Seconds between `outbox.stats` log lines (§8.7). */
export const STATS_SECONDS = 300;

@Injectable()
export class OutboxRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private worker: OutboxWorker | null = null;
  private timer: NodeJS.Timeout | null = null;
  private pass: Promise<void> | null = null;
  private stopped = false;
  private lastStatsAt = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAILER) private readonly mailer: Mailer,
    private readonly db: WorkerDb,
  ) {}

  /** True once the worker was started. */
  get running(): boolean {
    return this.worker !== null && !this.stopped;
  }

  /** The worker, for tests that drive a pass themselves. Null when it was not started. */
  get outbox(): OutboxWorker | null {
    return this.worker;
  }

  onApplicationBootstrap(): void {
    if (!this.config.outboxWorkerOn) {
      log('info', 'outbox.not_started', { reason: 'switched_off' });
      return;
    }
    if (this.config.mailTransport !== 'smtp') {
      log('warn', 'outbox.not_started', { reason: 'mail_transport_memory' });
      return;
    }
    this.worker = new OutboxWorker(this.db.pool, this.mailer, {
      replyTo: this.config.clinicInbox,
      publicOrigin: this.config.publicOrigin,
      allowlist: this.config.stagingMailAllowlist,
    });
    log('info', 'outbox.started', { pollSeconds: POLL_SECONDS, kinds: SENT_KINDS.length });
    this.schedule();
  }

  private schedule(): void {
    if (this.stopped) {
      return;
    }
    // One pass at a time: the next one is planned only when this one has ended.
    this.timer = setTimeout(() => {
      this.pass = this.runPass().finally(() => {
        this.pass = null;
        this.schedule();
      });
    }, POLL_SECONDS * 1000);
    this.timer.unref();
  }

  private async runPass(): Promise<void> {
    const worker = this.worker;
    if (!worker) {
      return;
    }
    try {
      await worker.runOnce();
      if (Date.now() - this.lastStatsAt >= STATS_SECONDS * 1000) {
        this.lastStatsAt = Date.now();
        log('info', 'outbox.stats', { ...(await worker.stats()) });
      }
    } catch (error) {
      // For example the database is away. Only the SQLSTATE: a message can quote SQL or data. Tried again
      // on the next pass.
      log('error', 'outbox.pass_failed', {
        sqlState: sqlState(error) ?? 'none',
        errorName: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    // Let a pass that is mid-send record its result, then close the pool.
    await this.pass;
    await this.db.end();
  }
}
