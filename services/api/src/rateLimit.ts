import { HttpError } from './http.ts';

export class TokenBucket {
  capacity: number;
  refillPerSec: number;
  tokens: number;
  last: number;

  constructor(capacity: number, refillPerSec: number, now: number) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.tokens = capacity;
    this.last = now;
  }

  take(now: number): boolean {
    const elapsed = Math.max(0, now - this.last) / 1000;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);
      this.last = now;
    }
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }
}

export class RateLimiter {
  private capacity: number;
  private refillPerSec: number;
  private buckets = new Map<string, TokenBucket>();

  constructor(capacity: number, refillPerSec: number) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
  }

  take(key: string, now = Date.now()): boolean {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new TokenBucket(this.capacity, this.refillPerSec, now);
      this.buckets.set(key, bucket);
    }
    return bucket.take(now);
  }
}

/**
 * Crisis turns must never be blocked by a limiter. This helper makes that
 * explicit at the call site instead of hiding it in a config table.
 */
export function enforceRateLimit(limiter: RateLimiter, key: string, now: number): void {
  if (!limiter.take(key, now)) throw new HttpError(429, 'rate_limited');
}
