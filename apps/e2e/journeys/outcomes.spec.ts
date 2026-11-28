import { allocation, forProject } from '../fixtures/applicants';
import { test } from '../fixtures';
import { submitApplication } from '../helpers/application';
import { expectCasePage } from '../helpers/case-page';
import { screenshotEvidence } from '../helpers/evidence';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { paolo } from '../helpers/users';

// "Each outcome at desktop width" and "Each outcome at phone width" are covered across two files.
// Here: the referred and auto-declined rows. scored-case.spec.ts has the auto-approved row.
//
// Joel Reyes and Liza Navarro stay open (REFERRED), so each is submitted once per stack. Ramon
// Cruz is auto-declined, which is not open, so his journey repeats and runs at both widths.

test('each outcome at desktop width: Joel Reyes is referred for review with two reasons @desktop-only', async ({ as }) => {
  const { page } = await as(paolo);

  await submitApplication(page, allocation.referred.desktop);

  await expectCasePage(page, {
    applicant: 'Joel Reyes',
    request: '₱200,000.00 over 24 months',
    declaredIncome: '₱40,000.00',
    verifiedIncome: '₱40,000.00',
    banner: 'Referred for review',
    scoreLine: 'Score 612, grade C',
    reasons: ['Thin credit bureau file: 1 trade line.', 'Score 612 is in the referral band (600–699).'],
  });
  await expectNoHorizontalScroll(page);
  await screenshotEvidence(page, 'outcome-referred-joel-reyes');
});

test('each outcome at phone width: Liza Navarro is referred for review for an income difference @phone-only', async ({ as }) => {
  const { page } = await as(paolo);

  await submitApplication(page, allocation.referred.phone);

  await expectCasePage(page, {
    applicant: 'Liza Navarro',
    request: '₱180,000.00 over 24 months',
    declaredIncome: '₱60,000.00',
    verifiedIncome: '₱50,000.00',
    banner: 'Referred for review',
    scoreLine: 'Score 732, grade B',
    reasons: [/^Declared income ₱60,000\.00 differs from verified income ₱50,000\.00/],
  });
  await expectNoHorizontalScroll(page);
  await screenshotEvidence(page, 'outcome-referred-liza-navarro');
});

test('each outcome at each width: Ramon Cruz is auto-declined and not scored', async ({ as }) => {
  const { page } = await as(paolo);

  await submitApplication(page, forProject(allocation.autoDeclined, test.info()));

  await expectCasePage(page, {
    applicant: 'Ramon Cruz',
    request: '₱100,000.00 over 12 months',
    declaredIncome: '₱70,000.00',
    verifiedIncome: '₱70,000.00',
    banner: 'Auto-declined',
    scoreLine: 'Not scored',
    reasons: ['Possible match on the simulated sanctions list.'],
  });
  await expectNoHorizontalScroll(page);
  await screenshotEvidence(page, 'outcome-auto-declined-ramon-cruz');
});
