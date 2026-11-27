import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUSES,
  isApplicationStatus,
  OPEN_APPLICATION_STATUSES,
} from './application-status';

describe('application statuses', () => {
  it('has the thirteen statuses of the lifecycle', () => {
    expect([...APPLICATION_STATUSES].sort()).toEqual(
      [
        'APPROVED',
        'AUTO_APPROVED',
        'AUTO_DECLINED',
        'BOOKED',
        'BOOKING_FAILED',
        'BOOKING_PENDING_CHECK',
        'DECLINED',
        'DISBURSED',
        'DRAFT',
        'OFFER_ACCEPTED',
        'RECOMMENDED',
        'REFERRED',
        'SUBMITTED',
      ].sort(),
    );
    expect(APPLICATION_STATUSES).toHaveLength(13);
  });

  it.each(APPLICATION_STATUSES)('%s has a plain staff label', (status) => {
    expect(APPLICATION_STATUS_LABELS[status].length).toBeGreaterThan(0);
  });

  it('labels the statuses the spec names', () => {
    expect(APPLICATION_STATUS_LABELS.AUTO_APPROVED).toBe('Auto-approved');
    expect(APPLICATION_STATUS_LABELS.REFERRED).toBe('Referred for review');
    expect(APPLICATION_STATUS_LABELS.AUTO_DECLINED).toBe('Auto-declined');
    expect(APPLICATION_STATUS_LABELS.DRAFT).toBe('Draft');
    expect(APPLICATION_STATUS_LABELS.SUBMITTED).toBe('Submitted');
  });

  it('gives every status its own label', () => {
    expect(new Set(Object.values(APPLICATION_STATUS_LABELS)).size).toBe(APPLICATION_STATUSES.length);
  });

  it('keeps every status except AUTO_DECLINED, DECLINED, BOOKED and DISBURSED open', () => {
    const closed = APPLICATION_STATUSES.filter((status) => !OPEN_APPLICATION_STATUSES.includes(status));
    expect([...closed].sort()).toEqual(['AUTO_DECLINED', 'BOOKED', 'DECLINED', 'DISBURSED']);
    expect(OPEN_APPLICATION_STATUSES).toHaveLength(9);
  });

  it('recognises only the thirteen values', () => {
    expect(isApplicationStatus('REFERRED')).toBe(true);
    expect(isApplicationStatus('ON_HOLD')).toBe(false);
    expect(isApplicationStatus('referred')).toBe(false);
    expect(isApplicationStatus(undefined)).toBe(false);
  });
});
