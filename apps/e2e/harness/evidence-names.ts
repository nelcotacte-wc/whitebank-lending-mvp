import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Finds the key-step screenshot names the journeys declare, by reading their source, and checks them
// against the video's order (browser-journeys: "Screenshots sort in the video's order", design D9).
// Nothing here starts a stack or a browser.

const E2E_DIR = join(import.meta.dirname, '..');
const JOURNEYS_DIR = join(E2E_DIR, 'journeys');
const LOAN_JOURNEY_HELPER = join(E2E_DIR, 'helpers', 'loan-journey.ts');

/** The parts of the video, in order, each with the flow word its names carry: `<part>-<step>-<flow>-…`. */
export const PARTS: Readonly<Record<string, string>> = { '1': 'f1', '2': 'f2', '3': 'failure', '4': 'records' };

/** A name declared by a journey. */
export interface DeclaredName {
  /** The whole name, or only its static start when `partial` is true. */
  readonly name: string;
  /** A template literal: only the text before the first `${` is known. */
  readonly partial: boolean;
  /** Where it was found, for the failure message. */
  readonly where: string;
  /**
   * True for a name written in a `screenshotEvidence(page, '…')` call: those calls are in the order the
   * journey takes them. False for a name from a constant or a plan, whose place in the file is not.
   */
  readonly inCallOrder: boolean;
}

const NAME_START = /^\d-\d{2}-/;
const NAME = /^(?<part>\d)-(?<step>\d{2})-(?<flow>[a-z0-9]+)-(?<rest>[a-z0-9-]+)$/;

/** The applicant slug of a name: its last two words, as the journeys name them (`maria-santos`). */
function applicantOf(rest: string): string | undefined {
  const words = rest.split('-');
  return words.length >= 3 ? words.slice(-2).join('-') : undefined;
}

/**
 * Quoted strings in a source that start like a key-step name. A template literal counts with the text
 * before its first `${`; one that starts with `${` is dynamic from the first character and is not a name.
 */
function nameLiterals(source: string): { readonly text: string; readonly partial: boolean; readonly index: number }[] {
  const found: { text: string; partial: boolean; index: number }[] = [];
  for (const match of source.matchAll(/(?<quote>['"`])(?<text>[^'"`\n]*?)\k<quote>/g)) {
    const text = match.groups?.text ?? '';
    if (match.groups?.quote === '`' && text.includes('${')) {
      found.push({ text: text.slice(0, text.indexOf('${')), partial: true, index: match.index });
    } else {
      found.push({ text, partial: false, index: match.index });
    }
  }
  return found.filter((literal) => NAME_START.test(literal.text));
}

/** Names written in a journey source: in `screenshotEvidence` calls, and any other literal shaped like a name. */
export function declaredInSource(source: string, file: string): DeclaredName[] {
  const callArguments = new Set(
    [...source.matchAll(/screenshotEvidence\(\s*[\w.]+\s*,\s*/g)].map((match) => match.index + match[0].length),
  );
  return nameLiterals(source).map((literal) => ({
    name: literal.text,
    partial: literal.partial,
    where: `${file}:${String(source.slice(0, literal.index).split('\n').length)}`,
    inCallOrder: callArguments.has(literal.index),
  }));
}

/**
 * Names built by `stepName(plan, <offset>, '<what>')` in the shared F1/F2 helper, for every plan a journey
 * declares (`const x: LoanFlowPlan = { slug, part, flow, firstStep, … }`). A plan or helper this cannot
 * read is reported as a problem, so a changed shape fails the check instead of hiding names.
 */
export function declaredByPlans(
  journeySource: string,
  helperSource: string,
  file: string,
): { readonly names: DeclaredName[]; readonly problems: string[] } {
  const names: DeclaredName[] = [];
  const problems: string[] = [];
  const steps = [...helperSource.matchAll(/stepName\(\s*\w+\s*,\s*(\d+)\s*,\s*'([a-z0-9-]+)'\s*\)/g)].map((match) => ({
    offset: Number(match[1]),
    what: match[2] ?? '',
  }));
  for (const plan of journeySource.matchAll(/LoanFlowPlan\s*=\s*\{(?<body>[\s\S]*?)\n\};/g)) {
    const body = plan.groups?.body ?? '';
    const where = `${file}:${String(journeySource.slice(0, plan.index).split('\n').length)}`;
    const slug = /\bslug:\s*'([a-z0-9-]+)'/.exec(body)?.[1];
    const part = /\bpart:\s*(\d)/.exec(body)?.[1];
    const flow = /\bflow:\s*'([a-z0-9]+)'/.exec(body)?.[1];
    const firstStep = /\bfirstStep:\s*(\d+)/.exec(body)?.[1];
    if (slug === undefined || part === undefined || flow === undefined || firstStep === undefined) {
      problems.push(`${where}: a LoanFlowPlan without a slug, part, flow or firstStep this check can read.`);
      continue;
    }
    if (steps.length === 0) {
      problems.push(`helpers/loan-journey.ts has no stepName(plan, <offset>, '<what>') call this check can read.`);
      continue;
    }
    for (const { offset, what } of steps) {
      const step = String(Number(firstStep) + offset).padStart(2, '0');
      names.push({ name: `${part}-${step}-${flow}-${what}-${slug}`, partial: false, where: `${where} (plan)`, inCallOrder: false });
    }
  }
  return { names, problems };
}

/** Every name the journeys declare, and any problem reading them. Reads source files; runs nothing. */
export function declaredNames(): { readonly names: DeclaredName[]; readonly problems: string[] } {
  const helperSource = readFileSync(LOAN_JOURNEY_HELPER, 'utf8');
  const names: DeclaredName[] = [];
  const problems: string[] = [];
  const files = readdirSync(JOURNEYS_DIR)
    .filter((file) => file.endsWith('.spec.ts'))
    .sort();
  for (const file of files) {
    const source = readFileSync(join(JOURNEYS_DIR, file), 'utf8');
    names.push(...declaredInSource(source, file));
    const byPlans = declaredByPlans(source, helperSource, file);
    names.push(...byPlans.names);
    problems.push(...byPlans.problems);
  }
  return { names, problems };
}

interface Step {
  readonly step: number;
  readonly name: string;
  readonly where: string;
  readonly inCallOrder: boolean;
}

/**
 * Checks names against the video's order and returns what is wrong, one sentence each (empty when fine):
 * - the part is 1 to 4 and the flow word is that part's (1 f1, 2 f2, 3 failure, 4 records);
 * - per part and applicant, step numbers are consecutive from where that applicant starts, with no gap;
 * - per part and applicant, a step number is not given to two different names;
 * - per part and applicant, `screenshotEvidence` calls in a file go in ascending step order.
 * Sorted by name, the parts then sort 1, 2, 3, 4 and the steps by number, which is the video's order.
 */
export function checkEvidenceNames(declared: readonly DeclaredName[]): string[] {
  const problems: string[] = [];
  const groups = new Map<string, Step[]>();

  for (const entry of declared) {
    const parsed = NAME.exec(entry.name)?.groups;
    const start = /^(\d)-(\d{2})-([a-z0-9]+)-/.exec(entry.name);
    const part = parsed?.part ?? start?.[1];
    const flow = parsed?.flow ?? start?.[3];
    if (part === undefined || flow === undefined || PARTS[part] === undefined) {
      problems.push(`${entry.where}: "${entry.name}" is not in part 1 to 4 (1 f1, 2 f2, 3 failure, 4 records).`);
      continue;
    }
    if (flow !== PARTS[part]) {
      problems.push(`${entry.where}: "${entry.name}" is in part ${part}, so its flow word must be "${PARTS[part]}", not "${flow}".`);
    }
    if (entry.partial) {
      continue;
    }
    if (parsed === undefined) {
      problems.push(`${entry.where}: "${entry.name}" does not read <part>-<step>-<flow>-<what>-<applicant>.`);
      continue;
    }
    const applicant = applicantOf(parsed.rest ?? '');
    if (applicant === undefined) {
      problems.push(`${entry.where}: "${entry.name}" does not end with an applicant slug.`);
      continue;
    }
    const key = `part ${part}, ${applicant}`;
    const group = groups.get(key) ?? [];
    group.push({ step: Number(parsed.step), name: entry.name, where: entry.where, inCallOrder: entry.inCallOrder });
    groups.set(key, group);
  }

  for (const [label, group] of groups) {
    const byStep = new Map<number, Set<string>>();
    for (const item of group) {
      byStep.set(item.step, (byStep.get(item.step) ?? new Set<string>()).add(item.name));
    }
    for (const [step, namesAtStep] of byStep) {
      if (namesAtStep.size > 1) {
        problems.push(`${label}: step ${String(step)} is given to ${[...namesAtStep].map((name) => `"${name}"`).join(' and ')}.`);
      }
    }
    const steps = [...byStep.keys()].sort((a, b) => a - b);
    const first = steps[0] ?? 0;
    steps.forEach((step, index) => {
      if (step !== first + index) {
        problems.push(`${label}: steps are not consecutive, step ${String(first + index)} is missing before step ${String(step)}.`);
      }
    });
    let previous = 0;
    for (const item of group.filter((entry) => entry.inCallOrder)) {
      if (item.step <= previous) {
        problems.push(`${item.where}: "${item.name}" is after step ${String(previous)} in the file, so its number must be higher.`);
      }
      previous = item.step;
    }
  }
  return [...new Set(problems)];
}
