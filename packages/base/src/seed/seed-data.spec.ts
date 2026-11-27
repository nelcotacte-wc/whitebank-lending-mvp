import { ROLES } from '@whitebank-lending-mvp/core';
import { SEED_APPLICANTS, SEED_PERSONAL_LOAN_V1_RATES, SEED_STAFF } from './seed-data';
import { SEED_IDS } from './seed-ids';

describe('seed data', () => {
  it('has six staff, one per role plus a second approver', () => {
    expect(SEED_STAFF).toHaveLength(6);
    expect(new Set(SEED_STAFF.map((user) => user.role))).toEqual(new Set(ROLES));
  });

  it('has six applicants with SYN- references', () => {
    expect(SEED_APPLICANTS).toHaveLength(6);
    for (const applicant of SEED_APPLICANTS) {
      expect(applicant.customerRef).toMatch(/^SYN-\d{4}$/);
    }
  });

  it('has five grade rates', () => {
    expect(SEED_PERSONAL_LOAN_V1_RATES.map((rate) => rate.grade)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('uses only synthetic .test emails', () => {
    for (const user of SEED_STAFF) {
      expect(user.email).toMatch(/^[a-z.]+@whitebank\.test$/);
    }
  });

  it('never reuses an id', () => {
    const ids = JSON.stringify(SEED_IDS).match(/[0-9a-f-]{36}/g) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
