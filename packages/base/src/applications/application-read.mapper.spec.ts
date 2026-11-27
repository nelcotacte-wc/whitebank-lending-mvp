import { Role } from '@whitebank-lending-mvp/core';
import type { CaseEvent } from '../application-lifecycle/case-event.entity';
import { SYSTEM_ACTOR, toCaseEventView, toChangesView, UNKNOWN_STAFF_NAME } from './application-read.mapper';

function event(overrides: Partial<CaseEvent>): CaseEvent {
  return {
    id: 'e-1',
    tenantId: 't-1',
    applicationId: 'a-1',
    sequence: 1,
    actorType: 'staff',
    actorUserId: 'u-1',
    actorRole: Role.LoanOfficer,
    fromStatus: null,
    toStatus: 'DRAFT',
    reason: 'Application captured.',
    changes: {},
    occurredAt: new Date('2026-11-28T01:02:03.000Z'),
    ...overrides,
  };
}

describe('toCaseEventView (design D7: history actor mapping)', () => {
  const names = new Map([['u-1', 'Paolo Tan']]);

  it('maps a system row to "System (automated decision)" with the role label "System"', () => {
    const view = toCaseEventView(
      event({ actorType: 'system', actorUserId: null, actorRole: null, fromStatus: 'SUBMITTED', toStatus: 'REFERRED' }),
      names,
    );

    expect(view.actor).toEqual({ kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' });
    expect(view.actor).toBe(SYSTEM_ACTOR);
  });

  it('maps a staff row to the display name and the role label', () => {
    const view = toCaseEventView(event({}), names);

    expect(view.actor).toEqual({ kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' });
    expect(view).toMatchObject({ sequence: 1, occurredAt: '2026-11-28T01:02:03.000Z', fromStatus: null, toStatus: 'DRAFT' });
  });

  it('does not invent a name for a staff user it cannot find', () => {
    const view = toCaseEventView(event({ actorUserId: 'u-missing' }), names);

    expect(view.actor.displayName).toBe(UNKNOWN_STAFF_NAME);
  });
});

describe('toChangesView', () => {
  it('reads { before, after } objects', () => {
    expect(toChangesView({ before: { status: 'DRAFT' }, after: { status: 'SUBMITTED', version: 2 } })).toEqual({
      before: { status: 'DRAFT' },
      after: { status: 'SUBMITTED', version: 2 },
    });
  });

  it('reads a { field: { before, after } } shape as no changes, since the service never writes it', () => {
    expect(toChangesView({ amount: { before: null, after: '250000.00' } })).toEqual({ before: {}, after: {} });
  });

  it('reads an empty or malformed value as no changes', () => {
    expect(toChangesView({})).toEqual({ before: {}, after: {} });
    expect(toChangesView(null)).toEqual({ before: {}, after: {} });
    expect(toChangesView([1, 2])).toEqual({ before: {}, after: {} });
  });
});
