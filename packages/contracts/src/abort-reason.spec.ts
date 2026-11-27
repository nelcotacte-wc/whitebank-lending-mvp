import { abortReason } from './index';

describe('abortReason', () => {
  it('returns the abort reason when it is an Error', () => {
    const controller = new AbortController();
    const reason = new Error('deadline passed');
    controller.abort(reason);
    expect(abortReason(controller.signal)).toBe(reason);
  });

  it('returns a plain "aborted" error when the reason is not an Error', () => {
    const controller = new AbortController();
    controller.abort('stop');
    expect(abortReason(controller.signal).message).toBe('The call was aborted');
  });
});
