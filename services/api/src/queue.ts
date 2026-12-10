import { randomUUID } from 'node:crypto';

export interface Job {
  id: string;
  type: string;
  runAt: number;
  payload: Record<string, unknown>;
}

/**
 * Durable-job shape, in-memory implementation.
 *
 * This replaces `setTimeout` for things like the 30-minute craving follow-up.
 * The production version is the same interface backed by `pg_boss` or a table
 * with `SELECT ... FOR UPDATE SKIP LOCKED`, so a restart does not drop a check-in.
 */
export class MemoryQueue {
  private jobs: Job[] = [];
  private completed = new Set<string>();

  enqueue(
    type: string,
    payload: Record<string, unknown> = {},
    delayMs = 0,
    now = Date.now(),
  ): Job {
    const job: Job = { id: randomUUID(), type, runAt: now + Math.max(0, delayMs), payload };
    this.jobs.push(job);
    return job;
  }

  /** Jobs that are due and not yet completed, oldest first. */
  due(now = Date.now()): Job[] {
    return this.jobs
      .filter((job) => job.runAt <= now && !this.completed.has(job.id))
      .sort((a, b) => a.runAt - b.runAt);
  }

  complete(id: string): void {
    this.completed.add(id);
  }

  pending(now = Date.now()): number {
    return this.jobs.filter((job) => job.runAt <= now && !this.completed.has(job.id)).length;
  }

  all(): Job[] {
    return [...this.jobs];
  }
}

/**
 * Worker helper. In production this runs behind a lock so two workers do not
 * deliver the same follow-up twice.
 */
export async function processDueJobs(
  queue: MemoryQueue,
  handler: (job: Job) => Promise<void>,
  now = Date.now(),
): Promise<number> {
  let processed = 0;
  for (const job of queue.due(now)) {
    await handler(job);
    queue.complete(job.id);
    processed += 1;
  }
  return processed;
}
