import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUSES,
  ApplicationStatus,
  isApplicationStatus,
} from './application-status';

// Spec: application-lifecycle > "Every status has a staff label" and
// "An application is always in one status from a closed set".
const SPEC_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'AUTO_APPROVED',
  'AUTO_DECLINED',
  'REFERRED',
  'RECOMMENDED',
  'APPROVED',
  'DECLINED',
  'OFFER_ACCEPTED',
  'BOOKING_PENDING_CHECK',
  'BOOKED',
  'BOOKING_FAILED',
  'DISBURSED',
] as const;

describe('application status list', () => {
  it('holds exactly the thirteen statuses named in the spec', () => {
    expect([...APPLICATION_STATUSES].sort()).toEqual([...SPEC_STATUSES].sort());
  });

  it('has thirteen entries', () => {
    expect(APPLICATION_STATUSES).toHaveLength(13);
  });

  it('has no duplicate statuses', () => {
    expect(new Set(APPLICATION_STATUSES).size).toBe(APPLICATION_STATUSES.length);
  });

  it('keeps every ApplicationStatus constant equal to its own persisted string', () => {
    for (const [key, value] of Object.entries(ApplicationStatus)) {
      expect(value).toMatch(/^[A-Z]+(_[A-Z]+)*$/);
      expect(key.toUpperCase()).toBe(value.replace(/_/g, ''));
    }
  });

  it('refuses ON_HOLD, the value the spec says is not a status', () => {
    expect(isApplicationStatus('ON_HOLD')).toBe(false);
  });

  it.each([undefined, null, 0, '', 'draft', ' DRAFT', 'DRAFT ', {}, ['DRAFT']])(
    'refuses %p as a status',
    (value) => {
      expect(isApplicationStatus(value)).toBe(false);
    },
  );

  it.each(SPEC_STATUSES)('accepts %s as a status', (status) => {
    expect(isApplicationStatus(status)).toBe(true);
  });
});

describe('application status staff labels', () => {
  it.each(SPEC_STATUSES)('%s has a label', (status) => {
    expect(APPLICATION_STATUS_LABELS[status]).toBeDefined();
  });

  it.each(SPEC_STATUSES)('%s has a non-empty label that is not just whitespace', (status) => {
    const label = APPLICATION_STATUS_LABELS[status];
    expect(typeof label).toBe('string');
    expect(label.trim().length).toBeGreaterThan(0);
  });

  it.each(SPEC_STATUSES)('%s label has no stray leading or trailing whitespace', (status) => {
    const label = APPLICATION_STATUS_LABELS[status];
    expect(label).toBe(label.trim());
  });

  it.each(SPEC_STATUSES)('%s label is plain wording, not the raw status code', (status) => {
    const label = APPLICATION_STATUS_LABELS[status];
    expect(label).not.toBe(status);
    expect(label).not.toMatch(/_/);
  });

  it('labels AUTO_APPROVED as "Auto-approved"', () => {
    expect(APPLICATION_STATUS_LABELS.AUTO_APPROVED).toBe('Auto-approved');
  });

  it('labels REFERRED as "Referred for review"', () => {
    expect(APPLICATION_STATUS_LABELS.REFERRED).toBe('Referred for review');
  });

  it('labels AUTO_DECLINED as "Auto-declined"', () => {
    expect(APPLICATION_STATUS_LABELS.AUTO_DECLINED).toBe('Auto-declined');
  });

  it('has a label for every listed status and no label for anything else', () => {
    expect(Object.keys(APPLICATION_STATUS_LABELS).sort()).toEqual([...SPEC_STATUSES].sort());
    expect(Object.keys(APPLICATION_STATUS_LABELS).sort()).toEqual([...APPLICATION_STATUSES].sort());
  });

  it('has no label for ON_HOLD', () => {
    expect(APPLICATION_STATUS_LABELS).not.toHaveProperty('ON_HOLD');
  });

  it('gives each status a distinct label so staff can tell them apart', () => {
    const labels = APPLICATION_STATUSES.map((status) => APPLICATION_STATUS_LABELS[status]);
    expect(new Set(labels.map((label) => label.toLowerCase())).size).toBe(labels.length);
  });
});
