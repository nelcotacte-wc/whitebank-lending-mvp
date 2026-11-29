import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ThrottlerRequest, ThrottlerStorage } from '@nestjs/throttler';
import { TooManyModeChangesError } from '@whitebank-lending-mvp/core';
import { MODE_CHANGE_THROTTLE, SIGN_IN_THROTTLE } from '../config/app-config';
import { ModeChangeThrottlerGuard } from './mode-change-throttler.guard';

/** Gives the spec the guard's protected seams; the behaviour under test is the guard's own. */
class ExposedModeChangeGuard extends ModeChangeThrottlerGuard {
  run(props: ThrottlerRequest): Promise<boolean> {
    return this.handleRequest(props);
  }

  trackerFor(request: object): Promise<string> {
    return this.getTracker(request);
  }
}

const NOT_BLOCKED = { totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 };
const BLOCKED = { totalHits: 11, timeToExpire: 42, isBlocked: true, timeToBlockExpire: 42 };
const USER_ID = '0b6f3c5e-5f61-4c0b-8a43-1d1a2b3c4d5e';

function fakeStorage(result = NOT_BLOCKED): { storage: ThrottlerStorage; increment: jest.Mock } {
  const increment = jest.fn().mockResolvedValue(result);
  return { storage: { increment }, increment };
}

function fakeContext(request: object, setHeader = jest.fn()): ExecutionContext {
  class Handler {}
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader }) }),
    getClass: () => Handler,
    getHandler: () => function handler() {},
  } as unknown as ExecutionContext;
}

const ALL_THROTTLERS = [SIGN_IN_THROTTLE.address, SIGN_IN_THROTTLE.email, MODE_CHANGE_THROTTLE].map(({ name, limit, ttlMs }) => ({ name, limit, ttl: ttlMs }));

const named = (name: string) => {
  const found = ALL_THROTTLERS.find((throttler) => throttler.name === name);
  if (found === undefined) {
    throw new Error(`No throttler named ${name}`);
  }
  return found;
};

async function guardWith(storage: ThrottlerStorage): Promise<ExposedModeChangeGuard> {
  const guard = new ExposedModeChangeGuard({ throttlers: ALL_THROTTLERS }, storage, new Reflector());
  await guard.onModuleInit();
  return guard;
}

function propsFor(guard: ExposedModeChangeGuard, request: object, throttler: { name: string; limit: number; ttl: number }): ThrottlerRequest {
  return {
    context: fakeContext(request),
    limit: throttler.limit,
    ttl: throttler.ttl,
    blockDuration: throttler.ttl,
    throttler,
    getTracker: (req: Record<string, unknown>) => guard.trackerFor(req),
    // The key names the throttler and the tracker, so the spec can read both from the storage call.
    generateKey: (_context: ExecutionContext, tracker: string, name: string) => `${name}|${tracker}`,
  };
}

describe('ModeChangeThrottlerGuard (mode-change rate limit, design D10)', () => {
  const request = { ip: '203.0.113.7', headers: {}, principal: { userId: USER_ID } };

  it.each(['email', 'address'])('ignores the %s sign-in throttler: it returns true and never touches the storage', async (name) => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    const allowed = await guard.run(propsFor(guard, request, named(name)));

    expect(allowed).toBe(true);
    expect(increment).not.toHaveBeenCalled();
  });

  it('counts the mode_change throttler under the signed-in user id, not the network address', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    const allowed = await guard.run(propsFor(guard, request, named('mode_change')));

    expect(allowed).toBe(true);
    expect(increment).toHaveBeenCalledTimes(1);
    expect(increment.mock.calls[0]?.[0]).toBe(`mode_change|user:${USER_ID}`);
  });

  it('falls back to the address only when the request carries no principal', async () => {
    const guard = await guardWith(fakeStorage().storage);

    await expect(guard.trackerFor({ ip: '203.0.113.7' })).resolves.toBe('ip:203.0.113.7');
    await expect(guard.trackerFor({ principal: { userId: USER_ID }, ip: '203.0.113.7' })).resolves.toBe(`user:${USER_ID}`);
  });

  it('across a whole request with all three throttlers configured, counts only mode_change', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    const allowed = await guard.canActivate(fakeContext(request));

    expect(allowed).toBe(true);
    expect(increment.mock.calls.map((call: unknown[]) => call[4])).toEqual(['mode_change']);
  });

  it('over the limit, throws TooManyModeChangesError with the seconds to wait and sets a plain Retry-After only', async () => {
    const { storage } = fakeStorage(BLOCKED);
    const setHeader = jest.fn();

    const attempt = (await guardWith(storage)).canActivate(fakeContext(request, setHeader));

    await expect(attempt).rejects.toBeInstanceOf(TooManyModeChangesError);
    await expect(attempt).rejects.toMatchObject({ retryAfterSeconds: 42 });
    expect(setHeader.mock.calls).toEqual([['Retry-After', '42']]);
  });
});
