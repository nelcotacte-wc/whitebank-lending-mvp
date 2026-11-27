import { EMPLOYMENT_TYPE_LABELS } from './employment-type-labels';

describe('EMPLOYMENT_TYPE_LABELS', () => {
  it('words each employment type for staff', () => {
    expect(EMPLOYMENT_TYPE_LABELS).toEqual({ employed: 'Employed', self_employed: 'Self-employed' });
  });
});
