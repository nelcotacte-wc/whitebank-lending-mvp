import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ThrottlerRequest, ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerGuard } from '@nestjs/throttler';
import { MODE_CHANGE_THROTTLE, SIGN_IN_THROTTLE } from '../config/app-config';
import { SignInThrottlerGuard } from './sign-in-throttler.guard';

/** Gives the spec the guard's protected seams; the behaviour under test is the guard's own. */
class ExposedSignInGuard extends SignInThrottlerGuard {
  run(props: ThrottlerRequest): Promise<boolean> {
    return this.handleRequest(props);
  }

  trackerFor(request: { body?: { email?: unknown }; ip?: string }): Promise<string> {
    return this.getTracker(request);
  }
}

const NOT_BLOCKED = { totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 };

function fakeStorage(): { storage: ThrottlerStorage; increment: jest.Mock } {
  const increment = jest.fn().mockResolvedValue(NOT_BLOCKED);
  return { storage: { increment }, increment };
}

function fakeContext(request: object): ExecutionContext {
  class Handler {}
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader: jest.fn() }) }),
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

async function guardWith(storage: ThrottlerStorage): Promise<ExposedSignInGuard> {
  const guard = new ExposedSignInGuard({ throttlers: ALL_THROTTLERS }, storage, new Reflector());
  await guard.onModuleInit();
  return guard;
}

function propsFor(guard: ExposedSignInGuard, request: object, throttler: { name: string; limit: number; ttl: number }): ThrottlerRequest {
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

describe('SignInThrottlerGuard (sign-in rate limit, design D5 and D13)', () => {
  it('is a throttler guard', async () => {
    expect(await guardWith(fakeStorage().storage)).toBeInstanceOf(ThrottlerGuard);
  });

  it('ignores the mode_change throttler: it returns true and never touches the storage', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    const allowed = await guard.run(propsFor(guard, { ip: '203.0.113.7', body: { email: 'leo.santiago@whitebank.test' } }, named('mode_change')));

    expect(allowed).toBe(true);
    expect(increment).not.toHaveBeenCalled();
  });

  it('counts the address throttler under the network address, whatever email the body carries', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    await guard.run(propsFor(guard, { ip: '203.0.113.7', body: { email: 'leo.santiago@whitebank.test' } }, named('address')));

    expect(increment).toHaveBeenCalledTimes(1);
    expect(increment.mock.calls[0]?.[0]).toBe('address|ip:203.0.113.7');
  });

  it('counts the email throttler under the normalised email', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    await guard.run(propsFor(guard, { ip: '203.0.113.7', body: { email: '  Leo.Santiago@WhiteBank.test ' } }, named('email')));

    expect(increment).toHaveBeenCalledTimes(1);
    expect(increment.mock.calls[0]?.[0]).toBe('email|email:leo.santiago@whitebank.test');
  });

  it('across a whole request with all three throttlers configured, counts only the address and the email', async () => {
    const { storage, increment } = fakeStorage();
    const guard = await guardWith(storage);

    const allowed = await guard.canActivate(fakeContext({ ip: '203.0.113.7', headers: {}, body: { email: 'leo.santiago@whitebank.test' } }));

    expect(allowed).toBe(true);
    const countedNames = increment.mock.calls.map((call: unknown[]) => call[4]);
    expect([...countedNames].sort()).toEqual(['address', 'email']);
  });
});
