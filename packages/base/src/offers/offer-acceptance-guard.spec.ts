import { OfferNotAvailableError, Role } from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import type { TransitionGuardContext } from '../application-lifecycle/transitions';
import { offerAcceptanceGuard } from './offer-acceptance-guard';
import { OfferAcceptance } from './offer-acceptance.entity';
import { Offer } from './offer.entity';

const staff = { type: 'staff', userId: 'u-1', role: Role.LoanOfficer } as const;

/** A manager that answers findOneBy per entity from the rows it is given. */
function context(rows: { offer?: unknown; acceptance?: unknown }, overrides: Partial<TransitionGuardContext> = {}): TransitionGuardContext {
  const findOneBy = jest.fn((entity: unknown) => Promise.resolve(entity === Offer ? (rows.offer ?? null) : entity === OfferAcceptance ? (rows.acceptance ?? null) : null));
  return {
    manager: { findOneBy } as unknown as EntityManager,
    application: { id: 'a-1' } as TransitionGuardContext['application'],
    actor: staff,
    to: 'OFFER_ACCEPTED',
    reason: 'reason',
    changes: { before: { status: 'AUTO_APPROVED' }, after: { acceptanceId: 'x-1' } },
    ...overrides,
  };
}

describe('offerAcceptanceGuard (AUTO_APPROVED or APPROVED to OFFER_ACCEPTED)', () => {
  it('passes when the offer exists and the move names the actor\'s own acceptance of it', async () => {
    await expect(
      offerAcceptanceGuard(context({ offer: { id: 'o-1' }, acceptance: { id: 'x-1', recordedBy: 'u-1' } })),
    ).resolves.toBeUndefined();
  });

  it('looks the acceptance up by id, application and offer', async () => {
    const ctx = context({ offer: { id: 'o-1' }, acceptance: { id: 'x-1', recordedBy: 'u-1' } });

    await offerAcceptanceGuard(ctx);

    expect(ctx.manager.findOneBy).toHaveBeenCalledWith(OfferAcceptance, { id: 'x-1', applicationId: 'a-1', offerId: 'o-1' });
  });

  it('refuses with OFFER_NOT_AVAILABLE when the application has no offer', async () => {
    const attempt = offerAcceptanceGuard(context({}));

    await expect(attempt).rejects.toBeInstanceOf(OfferNotAvailableError);
    await expect(attempt).rejects.toThrow("Prepare the offer before recording the borrower's acceptance.");
  });

  it('fails with a plain error when the acceptance the move names is not stored', async () => {
    const attempt = offerAcceptanceGuard(context({ offer: { id: 'o-1' } }));

    await expect(attempt).rejects.toThrow('only with the actor\'s own acceptance recorded first');
    await expect(attempt).rejects.not.toBeInstanceOf(OfferNotAvailableError);
  });

  it('fails when the stored acceptance was recorded by someone else', async () => {
    await expect(
      offerAcceptanceGuard(context({ offer: { id: 'o-1' }, acceptance: { id: 'x-1', recordedBy: 'u-2' } })),
    ).rejects.toThrow('own acceptance recorded first');
  });

  it('fails when the move names no acceptance', async () => {
    await expect(
      offerAcceptanceGuard(context({ offer: { id: 'o-1' } }, { changes: { after: {} } })),
    ).rejects.toThrow('own acceptance recorded first');
  });

  it('fails closed for the system actor', async () => {
    await expect(offerAcceptanceGuard(context({}, { actor: { type: 'system' } }))).rejects.toThrow(
      'Only a loan officer moves a case to OFFER_ACCEPTED',
    );
  });
});
