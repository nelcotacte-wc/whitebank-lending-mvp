import { expect, test } from '@playwright/test';
import {
  checkEvidenceNames,
  declaredByPlans,
  declaredInSource,
  declaredNames,
  PARTS,
  type DeclaredName,
} from './evidence-names';

// browser-journeys: "Screenshots sort in the video's order". These tests read the journeys' source for the
// key-step names they declare and never use `page`, `context` or `browser`, so no browser starts and no
// stack is needed. Only the checks on the real names say "the screenshots sort in the video's order": a full
// run with E2E_KEY_STEPS=1 then writes exactly these names.

/** A name as a `screenshotEvidence` call in a journey would declare it. */
function call(name: string, where = 'sample.spec.ts:1'): DeclaredName {
  return { name, partial: false, where, inCallOrder: true };
}

/** The names sorted as a file listing sorts them. */
function sortedByName(names: readonly string[]): string[] {
  return [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

test.describe('the names the journeys declare', () => {
  const declared = declaredNames();

  test('are read from the journeys, with no plan or helper this check cannot read', () => {
    expect(declared.problems).toEqual([]);
    const parts = new Set(declared.names.map((entry) => entry.name.slice(0, 1)));
    // Every part of the video has at least one declared name.
    for (const part of Object.keys(PARTS)) {
      expect(parts.has(part), `no part ${part} (${PARTS[part] ?? ''}) key-step name was found in journeys/*.spec.ts`).toBe(true);
    }
    for (const part of parts) {
      expect(Object.keys(PARTS), `part ${part} is not a part of the video`).toContain(part);
    }
  });

  test('follow the video order: parts 1 to 4 with their flow word, and consecutive steps per applicant', () => {
    expect(checkEvidenceNames(declared.names)).toEqual([]);
  });

  test('sort by name with every F1 step before F2, F2 before the failure, and those before the records', () => {
    const names = [...new Set(declared.names.filter((entry) => !entry.partial).map((entry) => entry.name))];
    const sorted = sortedByName(names);

    // A file listing sorts by characters. The video's order is numeric: by part, then by step. They must agree,
    // which fails for a step that is not two digits or a part that is not one.
    const keys = sorted.map((name) => {
      const match = /^(\d)-(\d{2})-/.exec(name);
      if (match === null) {
        throw new Error(`"${name}" does not start <part>-<two-digit step>-, so it cannot sort in the video's order.`);
      }
      return { part: Number(match[1]), step: Number(match[2]) };
    });
    const numeric = [...keys].sort((a, b) => a.part - b.part || a.step - b.step);
    expect(keys).toEqual(numeric);

    // Every name of one part sorts below every name of the next part that has any.
    const parts = Object.keys(PARTS);
    for (const [index, part] of parts.entries()) {
      const next = parts[index + 1];
      if (next === undefined) {
        continue;
      }
      const lower = sorted.filter((name) => name.startsWith(`${part}-`));
      const higher = sorted.filter((name) => name.startsWith(`${next}-`));
      const last = lower.at(-1);
      const first = higher.at(0);
      if (last !== undefined && first !== undefined) {
        expect(last < first, `"${last}" (part ${part}) must sort below "${first}" (part ${next})`).toBe(true);
      }
    }
    for (const name of sorted) {
      expect(name.split('-')[2], name).toBe(PARTS[name.slice(0, 1)]);
    }
  });
});

test.describe('the check itself', () => {
  test('passes names that follow the video order', () => {
    const good = [
      '1-01-f1-auto-approved-maria-santos',
      '1-02-f1-decision-record-maria-santos',
      '1-01-f1-auto-approved-rafael-gomez',
      '1-02-f1-decision-record-rafael-gomez',
      '2-01-f2-referred-joel-reyes',
      '2-02-f2-recommended-joel-reyes',
      '3-01-failure-booking-timeout-maria-santos',
      '4-01-records-schedule-maria-santos',
    ].map((name) => call(name));
    expect(checkEvidenceNames(good)).toEqual([]);
  });

  test('reports a part 2 name that sorts before part 1', () => {
    const renamed = [call('1-01-f1-auto-approved-maria-santos'), call('0-01-f2-referred-joel-reyes')];
    const problems = checkEvidenceNames(renamed);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"0-01-f2-referred-joel-reyes" is not in part 1 to 4');
  });

  test('reports a name whose flow word is not its part', () => {
    const problems = checkEvidenceNames([call('2-01-f1-referred-joel-reyes'), call('4-01-failure-schedule-maria-santos')]);
    expect(problems).toEqual([
      'sample.spec.ts:1: "2-01-f1-referred-joel-reyes" is in part 2, so its flow word must be "f2", not "f1".',
      'sample.spec.ts:1: "4-01-failure-schedule-maria-santos" is in part 4, so its flow word must be "records", not "failure".',
    ]);
  });

  test('reports a part after 4', () => {
    const problems = checkEvidenceNames([call('5-01-f2-referred-joel-reyes')]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('is not in part 1 to 4');
  });

  test('reports a gap in an applicant\'s numbering', () => {
    const problems = checkEvidenceNames([call('2-01-f2-referred-joel-reyes'), call('2-03-f2-approved-joel-reyes')]);
    expect(problems).toEqual(['part 2, joel-reyes: steps are not consecutive, step 2 is missing before step 3.']);
  });

  test('reports numbering that goes backwards in a file', () => {
    const problems = checkEvidenceNames([
      call('2-02-f2-recommended-joel-reyes', 'sample.spec.ts:10'),
      call('2-01-f2-referred-joel-reyes', 'sample.spec.ts:20'),
    ]);
    expect(problems).toEqual([
      'sample.spec.ts:20: "2-01-f2-referred-joel-reyes" is after step 2 in the file, so its number must be higher.',
    ]);
  });

  test('reports two different names given the same step', () => {
    const problems = checkEvidenceNames([call('2-01-f2-referred-joel-reyes'), call('2-01-f2-recommended-joel-reyes')]);
    expect(problems.join('\n')).toContain('step 1 is given to "2-01-f2-referred-joel-reyes" and "2-01-f2-recommended-joel-reyes"');
  });

  test('lets an applicant start at any step, for example the records of F2 after those of F1', () => {
    const problems = checkEvidenceNames([
      call('4-01-records-case-page-maria-santos'),
      call('4-01-records-case-page-rafael-gomez'),
      call('4-02-records-case-page-joel-reyes'),
      call('4-02-records-case-page-liza-navarro'),
    ]);
    expect(problems).toEqual([]);
  });

  test('numbers each applicant on their own, so two applicants may both start at 01', () => {
    const problems = checkEvidenceNames([
      call('1-01-f1-auto-approved-maria-santos'),
      call('1-01-f1-auto-approved-rafael-gomez'),
      call('1-02-f1-decision-record-rafael-gomez'),
    ]);
    expect(problems).toEqual([]);
  });
});

test.describe('the reader of journey source', () => {
  test('finds names in screenshotEvidence calls, constants and template literals with a static start', () => {
    const source = [
      "await screenshotEvidence(page, '1-01-f1-one-maria-santos');",
      "const plan = { screenshot: '2-02-f2-two-joel-reyes' };",
      'await screenshotEvidence(page, `3-01-failure-${what}-maria-santos`);',
      'await screenshotEvidence(page, `${prefix}-04`);',
      "await screenshotEvidence(page, 'outcome-auto-declined-ramon-cruz');",
    ].join('\n');
    const found = declaredInSource(source, 'sample.spec.ts');
    expect(found.map((entry) => [entry.name, entry.partial, entry.inCallOrder])).toEqual([
      ['1-01-f1-one-maria-santos', false, true],
      ['2-02-f2-two-joel-reyes', false, false],
      ['3-01-failure-', true, true],
    ]);
  });

  test('builds the plan names from the plan and the steps the shared helper takes', () => {
    // Both spellings the helper uses: the plan itself, and the plan's screenshot names inside `keyStep`.
    const helper = "stepName(plan, 0, 'offer');\nawait keyStep(page, plan, (shots) => stepName(shots, 1, 'accepted'));";
    const journey = ["const p: LoanFlowPlan = {", "  slug: 'joel-reyes',", '  part: 2,', "  flow: 'f2',", '  firstStep: 7,', '};'].join('\n');
    const { names, problems } = declaredByPlans(journey, helper, 'sample.spec.ts');
    expect(problems).toEqual([]);
    expect(names.map((entry) => entry.name)).toEqual(['2-07-f2-offer-joel-reyes', '2-08-f2-accepted-joel-reyes']);
  });

  test('reports a plan it cannot read instead of skipping it', () => {
    const { names, problems } = declaredByPlans("const p: LoanFlowPlan = {\n  slug: 'joel-reyes',\n};", "stepName(plan, 0, 'offer');", 'sample.spec.ts');
    expect(names).toEqual([]);
    expect(problems).toHaveLength(1);
  });
});
