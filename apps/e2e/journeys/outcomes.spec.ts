import { allocation, forProject } from '../fixtures/applicants';
import { test } from '../fixtures';
import { submitApplication } from '../helpers/application';
import { expectCasePage } from '../helpers/case-page';
import { screenshotEvidence } from '../helpers/evidence';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { paolo } from '../helpers/users';

// "Each outcome at desktop width" and "Each outcome at phone width" are covered across three files.
// Here: the auto-declined row. scored-case.spec.ts has the auto-approved row, and referred-case.spec.ts
// has the referred rows (Joel Reyes and Liza Navarro), as the first step of their F2 journeys.
//
// Ramon Cruz is auto-declined, which is not open, so his journey repeats and runs at both widths.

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
