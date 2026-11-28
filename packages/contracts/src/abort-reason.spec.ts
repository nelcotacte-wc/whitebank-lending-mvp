import { runInNewContext } from 'node:vm';
import { abortReason } from './index';

describe('abortReason', () => {
  it('returns the abort reason when it is an Error', () => {
    const controller = new AbortController();
    const reason = new Error('deadline passed');
    controller.abort(reason);
    expect(abortReason(controller.signal)).toBe(reason);
  });

  it('returns an Error made in another realm as it is', () => {
    const controller = new AbortController();
    const reason: unknown = runInNewContext('new Error("x")');
    expect(reason).not.toBeInstanceOf(Error);
    controller.abort(reason);
    expect(abortReason(controller.signal)).toBe(reason);
  });

  it('returns a plain "aborted" error when the reason is not an Error', () => {
    const controller = new AbortController();
    controller.abort('stop');
    expect(abortReason(controller.signal).message).toBe('The call was aborted');
  });
});
