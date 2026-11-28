import { ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import { callWithDeadline } from './port-deadline';

const TIMEOUT_MS = 100;

describe('callWithDeadline', () => {
  it('returns the answer as available', async () => {
    await expect(callWithDeadline(TIMEOUT_MS, () => Promise.resolve('answer'))).resolves.toEqual({ status: 'available', result: 'answer' });
  });

  it('reads a ServiceUnavailableError as unavailable with its cause', async () => {
    await expect(callWithDeadline(TIMEOUT_MS, () => Promise.reject(new ServiceUnavailableError('core_banking', 'outage')))).resolves.toEqual({
      status: 'unavailable',
      cause: 'outage',
    });
  });

  it('reads a call that never answers as a timeout when the deadline passes', async () => {
    await expect(callWithDeadline(TIMEOUT_MS, () => new Promise<never>(() => undefined))).resolves.toEqual({
      status: 'unavailable',
      cause: 'timeout',
    });
  });

  it('passes the deadline\'s signal to the port so it can stop', async () => {
    let received: AbortSignal | undefined;

    await callWithDeadline(TIMEOUT_MS, (options) => {
      received = options.signal;
      return Promise.resolve(1);
    });

    expect(received).toBeInstanceOf(AbortSignal);
  });

  it('throws any other error, since a rejected request or a bug is not an outage', async () => {
    await expect(callWithDeadline(TIMEOUT_MS, () => Promise.reject(new Error('bug')))).rejects.toThrow('bug');
  });
});
