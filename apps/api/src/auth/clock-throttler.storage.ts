import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Clock } from '@whitebank-lending-mvp/core';

interface Window {
  hits: number;
  endsAt: number;
}

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

const PRUNE_ABOVE_KEYS = 10_000;

/**
 * In-memory fixed-window store for the sign-in throttle, driven by the injected
 * clock so the window can be tested without waiting (design D5). Correct for a
 * single API instance only. Times returned are in seconds, as the guard expects.
 */
export class ClockThrottlerStorage implements ThrottlerStorage {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly clock: Clock) {}

  increment(key: string, ttl: number, limit: number): Promise<ThrottlerStorageRecord> {
    const now = this.clock.now().getTime();
    this.pruneExpired(now);
    const current = this.windows.get(key);
    const window = current && current.endsAt > now ? current : { hits: 0, endsAt: now + ttl };
    window.hits += 1;
    this.windows.set(key, window);

    const secondsLeft = Math.ceil((window.endsAt - now) / 1000);
    const isBlocked = window.hits > limit;
    return Promise.resolve({
      totalHits: window.hits,
      timeToExpire: secondsLeft,
      isBlocked,
      timeToBlockExpire: isBlocked ? secondsLeft : 0,
    });
  }

  /**
   * Forgets every window. A seam for tests that send many requests in one run and must not move the clock to
   * clear the limits (moving it also ages the sessions they hold). Nothing in the API calls it.
   */
  reset(): void {
    this.windows.clear();
  }

  private pruneExpired(now: number): void {
    if (this.windows.size < PRUNE_ABOVE_KEYS) {
      return;
    }
    for (const [key, window] of this.windows) {
      if (window.endsAt <= now) {
        this.windows.delete(key);
      }
    }
  }
}
