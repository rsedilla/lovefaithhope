import { Module } from '@nestjs/common';
import { OutboxRunner } from './outbox.runner.js';
import { WorkerDb } from './worker-db.js';

// The notifications module: the only place that holds the lfh_worker pool (SKILL.md §4.9, §15.5). It has no
// controller and no route: the worker reads the outbox on a timer (ADR 0038 Decision 1).
// At shutdown the runner lets its last pass end, then closes the pool.
@Module({
  providers: [WorkerDb, OutboxRunner],
  exports: [OutboxRunner],
})
export class NotificationsModule {}
