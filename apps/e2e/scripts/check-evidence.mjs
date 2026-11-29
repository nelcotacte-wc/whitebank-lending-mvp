// @ts-check
// Checks the evidence a run kept (design D4 and D8). Usage:
//   node scripts/check-evidence.mjs [selfcheck|e2e]      (selfcheck is the default)
// Run it after
//   E2E_RUN=selfcheck E2E_SELFCHECK=1 playwright test --project selfcheck     (selfcheck)
//   E2E_RUN=e2e playwright test --project desktop --project phone              (e2e)
// It reads the JSON report, the output folder and the HTML report, trusts nothing about the
// exit status of that run, and fails closed: any check that cannot be shown to hold is a FAIL.
// It prints one line per check and never the demo password or a line that holds it.

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The parts of Playwright's JSON report this script reads.
 * @typedef {{ path?: string, contentType?: string }} Attachment
 * @typedef {{ message?: string }} ReportError
 * @typedef {{ status?: string, error?: ReportError, errors?: ReportError[], attachments?: Attachment[] }} Result
 * @typedef {{ projectName?: string, status?: string, results?: Result[] }} ReportTest
 * @typedef {{ file?: string, title?: string, tests?: ReportTest[] }} Spec
 * @typedef {{ specs?: Spec[], suites?: Suite[] }} Suite
 * @typedef {{ startTime?: string, unexpected?: number, flaky?: number, skipped?: number }} Stats
 * @typedef {{ suites?: Suite[], errors?: unknown[], stats?: Stats }} Report
 * @typedef {{ file: string, title: string, project: string, test: ReportTest }} Found
 *
 * One line of output.
 * @typedef {{ ok: boolean, name: string, reason: string }} Check
 *
 * Where a mode keeps what it wrote, and what the checks need to know about the run.
 * @typedef {{ mode: string, output: string, reportJson: string, htmlReport: string, runCommand: string }} RunPaths
 * @typedef {{ paths: RunPaths, data: Report, tests: Found[] }} Run
 *
 * What a search of one place found: matches, files looked at, and what could not be opened.
 * @typedef {{ matches: number, files: number, problems: string[] }} Search
 */

const MODES = ['selfcheck', 'e2e'];
const E2E_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Kept in step with EVIDENCE_DIR in helpers/evidence.ts, as `demoPassword` below is with
// helpers/sign-in.ts: this is plain Node and cannot import the TypeScript helper.
const EVIDENCE_DIR = join(E2E_ROOT, 'test-results', 'evidence');
const PASSWORD_VARIABLE = 'SEED_DEMO_PASSWORD';
const NEVER_EXISTS = 'A heading that never exists';
const UNZIP_MAX_BUFFER_BYTES = 1024 * 1024 * 1024;
const ZIP_MAGIC = Buffer.from('PK\u0003\u0004', 'latin1');

// Playwright writes `.last-run.json` (the run's status and failed test ids) into the output
// folder after every run. It holds no screenshot, trace or page content, so it is run
// bookkeeping, not evidence kept for a test. It is still searched for the password.
const PLAYWRIGHT_RUN_STATE = '.last-run.json';

// A full `e2e` run: every project, the six saved sessions, and the sign-in journeys at both widths.
const REQUIRED_PROJECTS = ['setup-preflight', 'setup-auth', 'setup', 'desktop', 'phone'];
// Kept in step with SAVED_SESSION_USERS in helpers/users.ts, as EVIDENCE_DIR is with
// helpers/evidence.ts: this is plain Node and cannot import the TypeScript helper. Every seeded user has a
// saved session since AIM-10 part 2 (design D5).
const REQUIRED_SESSIONS = ['Paolo Tan', 'Rina Aquino', 'Ben Castro', 'Marco Bautista', 'Ella Reyes', 'Leo Santiago'];
const SIGN_IN_JOURNEYS = 'journeys/sign-in.spec.ts';
const JOURNEY_PROJECTS = ['desktop', 'phone'];
const JOURNEYS_DIR = join(E2E_ROOT, 'journeys');

// ---- results

/**
 * @param {boolean} ok
 * @param {string} name
 * @param {string} reason
 * @returns {Check}
 */
function check(ok, name, reason) {
  return { ok, name, reason };
}

/**
 * @param {Check[]} checks
 * @returns {number} the process exit code
 */
function printChecks(checks) {
  for (const line of checks) {
    process.stdout.write(`${line.ok ? 'PASS' : 'FAIL'} ${line.name}: ${line.reason}\n`);
  }
  const failed = checks.filter((line) => !line.ok).length;
  process.stdout.write(failed === 0 ? 'All evidence checks hold.\n' : `${failed} evidence check(s) failed.\n`);
  return failed === 0 ? 0 : 1;
}

// ---- the run and its report

/**
 * @param {string[]} argv the arguments after the script name
 * @returns {string | undefined} the mode, or undefined when the arguments are not a mode
 */
function parseMode(argv) {
  const requested = argv[0] ?? 'selfcheck';
  return MODES.includes(requested) && argv.length <= 1 ? requested : undefined;
}

/**
 * @param {string} mode
 * @returns {RunPaths}
 */
function pathsFor(mode) {
  return {
    mode,
    output: join(E2E_ROOT, 'test-results', mode),
    reportJson: join(E2E_ROOT, 'test-results', `${mode}-results.json`),
    htmlReport: join(E2E_ROOT, 'playwright-report', mode),
    runCommand: `pnpm --filter @whitebank-lending-mvp/e2e ${mode}`,
  };
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
function isMissingFile(error) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/**
 * @param {RunPaths} paths
 * @returns {{ data?: Report, failure?: Check }} the parsed report, or the check that says why not
 */
function readReport(paths) {
  const file = `test-results/${paths.mode}-results.json`;
  try {
    const parsed = /** @type {unknown} */ (JSON.parse(readFileSync(paths.reportJson, 'utf8')));
    return { data: /** @type {Report} */ (parsed) };
  } catch (error) {
    const reason = isMissingFile(error)
      ? `${file} is missing: run the ${paths.mode} project first (${paths.runCommand})`
      : `${file} cannot be read as JSON`;
    return { failure: check(false, 'report', reason) };
  }
}

/**
 * @param {Suite} suite
 * @param {Found[]} found
 * @returns {Found[]}
 */
function collectTests(suite, found) {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      found.push({ file: spec.file ?? '', title: spec.title ?? '', project: test.projectName ?? '', test });
    }
  }
  for (const child of suite.suites ?? []) {
    collectTests(child, found);
  }
  return found;
}

/**
 * @param {Report} data
 * @returns {Found[]}
 */
function testsOf(data) {
  /** @type {Found[]} */
  const found = [];
  for (const suite of data.suites ?? []) {
    collectTests(suite, found);
  }
  return found;
}

/**
 * @param {Run} run
 * @returns {Check[]}
 */
function checkReportBasics(run) {
  const errors = Array.isArray(run.data.errors) ? run.data.errors.length : 1;
  const errorReason = errors === 0 ? 'the run reported no global errors' : `the run reported ${errors} global error(s), such as a setup or config failure`;
  return [
    check(run.tests.length > 0, 'report', `${run.tests.length} test(s) in the report`),
    check(errors === 0, 'run errors', errorReason),
  ];
}

// ---- helpers over the report

/**
 * @param {Found} entry
 * @returns {Result | undefined}
 */
function lastResult(entry) {
  const results = entry.test.results ?? [];
  return results[results.length - 1];
}

/**
 * @param {Found} entry
 * @returns {boolean}
 */
function passedAsExpected(entry) {
  return entry.test.status === 'expected' && lastResult(entry)?.status === 'passed';
}

/**
 * @param {Found} entry
 * @returns {string}
 */
function statusOf(entry) {
  return lastResult(entry)?.status ?? entry.test.status ?? 'no status';
}

/**
 * @param {Found} entry
 * @returns {string}
 */
function describeOutcome(entry) {
  return `"${entry.title}" (${statusOf(entry)})`;
}

/**
 * Every attachment the report names for the test, whether or not it points at a file.
 * @param {Found} entry
 * @returns {Attachment[]}
 */
function allAttachments(entry) {
  return (entry.test.results ?? []).flatMap((result) => result.attachments ?? []);
}

/**
 * Attachments that point at a file (not an inline body).
 * @param {Found} entry
 * @returns {Attachment[]}
 */
function fileAttachments(entry) {
  return allAttachments(entry).filter((attachment) => attachment.path !== undefined && attachment.path !== '');
}

/**
 * @param {Attachment} attachment
 * @returns {string}
 */
function attachmentPath(attachment) {
  const path = attachment.path ?? '';
  return isAbsolute(path) ? path : resolve(E2E_ROOT, path);
}

/**
 * Every file under a folder, recursively. An absent folder holds none.
 * @param {string} folder
 * @returns {string[]}
 */
function listFiles(folder) {
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder, { recursive: true })
    .map((entry) => join(folder, String(entry)))
    .filter((path) => statSync(path).isFile());
}

// ---- e2e mode: a full, clean run

/**
 * @param {Run} run
 * @returns {Check}
 */
function checkNoUnexpectedFailures(run) {
  const notPassed = run.tests.filter((entry) => !passedAsExpected(entry));
  const stats = run.data.stats ?? {};
  const countersClean = (stats.unexpected ?? 1) === 0 && (stats.flaky ?? 1) === 0 && (stats.skipped ?? 1) === 0;
  if (notPassed.length > 0) {
    return check(false, 'no unexpected failures', `${notPassed.length} test(s) did not pass: ${notPassed.map(describeOutcome).join('; ')}`);
  }
  if (!countersClean) {
    return check(false, 'no unexpected failures', 'the report counts unexpected, flaky or skipped tests, or has no counters');
  }
  return check(true, 'no unexpected failures', `all ${run.tests.length} test(s) passed as expected`);
}

/**
 * The journey files on disk that no `desktop` or `phone` test in the report came from. A run
 * filtered to one file still runs the setup projects it depends on, so it passes the other
 * checks; this one catches it.
 * @param {Found[]} tests
 * @returns {string[]} the missing files, as the report names them (`journeys/<name>.spec.ts`)
 */
function missingJourneyFiles(tests) {
  const ran = new Set(tests.filter((entry) => JOURNEY_PROJECTS.includes(entry.project)).map((entry) => entry.file));
  return listFiles(JOURNEYS_DIR)
    .filter((path) => path.endsWith('.spec.ts'))
    .map((path) => relative(E2E_ROOT, path).split(sep).join('/'))
    .filter((file) => !ran.has(file))
    .sort();
}

/**
 * A single-file, filtered or `--no-deps` run passes its own tests, so being clean is not enough.
 * The report must hold, from the same run:
 * - a test in each of the five projects (`setup-preflight`, `setup-auth`, `setup`, `desktop`, `phone`)
 * - a `setup-auth` test for each of the six saved sessions
 * - a `journeys/sign-in.spec.ts` test in both `desktop` and `phone`
 * - a `desktop` or `phone` test from every `*.spec.ts` file under `journeys/` on disk
 * @param {Run} run
 * @returns {Check}
 */
function checkFullRun(run) {
  const problems = [];
  const projects = new Set(run.tests.map((entry) => entry.project));
  const missingProjects = REQUIRED_PROJECTS.filter((project) => !projects.has(project));
  if (missingProjects.length > 0) {
    problems.push(`no test ran in project(s) ${missingProjects.join(', ')}`);
  }
  const sessions = run.tests.filter((entry) => entry.project === 'setup-auth');
  const missingSessions = REQUIRED_SESSIONS.filter((name) => !sessions.some((entry) => entry.title.includes(name)));
  if (missingSessions.length > 0) {
    problems.push(`no setup-auth test saved the session of ${missingSessions.join(', ')}`);
  }
  for (const project of JOURNEY_PROJECTS) {
    const signIn = run.tests.filter((entry) => entry.project === project && entry.file.endsWith(SIGN_IN_JOURNEYS));
    if (signIn.length === 0) {
      problems.push(`no ${SIGN_IN_JOURNEYS} test ran in project ${project}`);
    }
  }
  const missingFiles = missingJourneyFiles(run.tests);
  if (missingFiles.length > 0) {
    problems.push(`no desktop or phone test ran from ${missingFiles.join(', ')}`);
  }
  if (problems.length > 0) {
    return check(false, 'full run', `this is a partial run: ${problems.join('; ')}`);
  }
  return check(true, 'full run', `all ${REQUIRED_PROJECTS.length} projects, the ${REQUIRED_SESSIONS.length} setup-auth sessions, the sign-in journeys at both widths and every journeys/*.spec.ts file ran`);
}

/**
 * Key-step screenshots only on request: with no E2E_KEY_STEPS=1, the evidence folder holds no
 * file newer than the run's start.
 * @param {Run} run
 * @returns {Check}
 */
function checkKeyStepScreenshots(run) {
  const name = 'key-step screenshots';
  if (process.env.E2E_KEY_STEPS === '1') {
    return check(true, name, 'requested with E2E_KEY_STEPS=1, so the evidence folder is not checked');
  }
  const started = Date.parse(run.data.stats?.startTime ?? '');
  if (Number.isNaN(started)) {
    return check(false, name, 'the report has no stats.startTime, so the run start is unknown');
  }
  const written = listFiles(EVIDENCE_DIR).filter((path) => statSync(path).mtimeMs > started);
  if (written.length > 0) {
    return check(false, name, `${written.length} file(s) in test-results/evidence/ were written during a run that did not request key steps`);
  }
  return check(true, name, 'E2E_KEY_STEPS was not set and test-results/evidence/ holds no file written during the run');
}

/**
 * @param {Run} run
 * @returns {Check[]}
 */
function checkE2eRun(run) {
  return [checkFullRun(run), checkNoUnexpectedFailures(run), checkKeyStepScreenshots(run)];
}

// ---- selfcheck mode: the planned tests and the evidence each keeps

/**
 * @param {Found[]} tests
 * @param {string} label
 * @param {(entry: Found) => boolean} predicate
 * @returns {{ entry?: Found | undefined, line: Check }}
 */
function findOne(tests, label, predicate) {
  const matches = tests.filter(predicate);
  const reason = matches.length === 1 ? 'found once in the report' : `found ${matches.length} times, expected once`;
  return { entry: matches.length === 1 ? matches[0] : undefined, line: check(matches.length === 1, `${label} present`, reason) };
}

/**
 * @param {string} label
 * @param {Found} entry
 * @param {string} passedReason
 * @returns {Check}
 */
function checkPassed(label, entry, passedReason) {
  const passed = passedAsExpected(entry);
  return check(passed, label, passed ? passedReason : `did not pass (${statusOf(entry)})`);
}

/**
 * A deliberate failure must end failed or timed out, on the planned assertion and no other.
 * @param {string} label
 * @param {Found} entry
 * @returns {Check}
 */
function checkFailedOnPurpose(label, entry) {
  const name = `${label} failed on purpose`;
  const result = lastResult(entry);
  const failed = result !== undefined && (result.status === 'failed' || result.status === 'timedOut');
  if (!failed) {
    return check(false, name, `it ended as ${result?.status ?? 'no result'}, expected failed`);
  }
  const message = [result.error?.message ?? '', ...(result.errors ?? []).map((error) => error.message ?? '')].join('\n');
  if (!message.includes(NEVER_EXISTS)) {
    return check(false, name, 'it failed, but not on the deliberate assertion');
  }
  return check(true, name, 'it failed on the deliberate assertion');
}

/**
 * The test's own folder under the output folder, from where the report says its first file is.
 * @param {string} output
 * @param {Found} entry
 * @returns {string | undefined}
 */
function ownFolder(output, entry) {
  const first = fileAttachments(entry)[0];
  if (first === undefined) {
    return undefined;
  }
  const inside = relative(output, attachmentPath(first));
  const top = inside.split(/[\\/]/)[0] ?? '';
  return inside.startsWith('..') || top === '' ? undefined : join(output, top);
}

/**
 * @param {Attachment} attachment
 * @returns {boolean}
 */
function isScreenshot(attachment) {
  const path = attachmentPath(attachment);
  return attachment.contentType === 'image/png' && path.endsWith('.png') && existsSync(path) && statSync(path).size > 0;
}

/**
 * @param {Attachment} attachment
 * @returns {boolean}
 */
function isTrace(attachment) {
  const path = attachmentPath(attachment);
  return path.endsWith('trace.zip') && existsSync(path);
}

/**
 * A deliberate failure on an `as()` context keeps a screenshot and a trace, and the report names both. The check is
 * the same for failure (a) and failure (d) (the fault-reset journey); `label` only names which one a result is for.
 * @param {Found} entry
 * @param {string | undefined} folder
 * @param {string} [label] the failure's name in the result, "deliberate failure (a)" by default
 * @returns {Check}
 */
function checkFailureEvidenceA(entry, folder, label = 'deliberate failure (a)') {
  const name = `${label} evidence`;
  const attachments = fileAttachments(entry);
  const onDisk = folder === undefined ? [] : listFiles(folder);
  const missing = [];
  if (!attachments.some(isScreenshot)) {
    missing.push('a screenshot in the report');
  }
  if (!attachments.some(isTrace)) {
    missing.push('a trace in the report');
  }
  if (!onDisk.some((path) => path.endsWith('.png')) || !onDisk.some((path) => path.endsWith('trace.zip'))) {
    missing.push('a .png or trace.zip on disk');
  }
  if (missing.length > 0) {
    return check(false, name, `missing ${missing.join(', ')}`);
  }
  return check(true, name, 'a screenshot (.png) and a trace.zip are kept and the report names both');
}

/**
 * Deliberate failure (b), the sign-in, keeps a screenshot and no trace.
 * @param {Found} entry
 * @param {string | undefined} folder
 * @returns {Check}
 */
function checkFailureEvidenceB(entry, folder) {
  const name = 'deliberate failure (b) evidence';
  const attachments = fileAttachments(entry);
  const onDisk = folder === undefined ? [] : listFiles(folder);
  const hasScreenshot = attachments.some(isScreenshot) && onDisk.some((path) => path.endsWith('.png'));
  const hasTrace = attachments.some(isTrace) || onDisk.some((path) => path.endsWith('trace.zip'));
  const problems = [];
  if (!hasScreenshot) {
    problems.push('no screenshot kept');
  }
  if (hasTrace) {
    problems.push('a trace.zip is kept for the sign-in failure');
  }
  if (problems.length > 0) {
    return check(false, name, problems.join('; '));
  }
  return check(true, name, 'a screenshot (.png) is kept and there is no trace.zip');
}

/**
 * @param {Found} entry
 * @returns {Check}
 */
function checkPassingKeepsNothing(entry) {
  const count = allAttachments(entry).length;
  const reason = count === 0 ? 'the report names no attachment for it' : `the report names ${count} attachment(s) for a passing journey`;
  return check(count === 0, 'passing journey (c) keeps nothing', reason);
}

/**
 * Every top-level entry in the output folder belongs to one of the three deliberate failures.
 * A folder for a passing test (c, e, the key-step test or the fresh-stack check) is a leftover.
 * @param {string} output
 * @param {(string | undefined)[]} ownedFolders
 * @returns {Check}
 */
function checkNoStrayOutput(output, ownedFolders) {
  const owned = new Set(ownedFolders.filter((folder) => folder !== undefined));
  const stray = existsSync(output)
    ? readdirSync(output)
        .filter((name) => name !== PLAYWRIGHT_RUN_STATE)
        .map((name) => join(output, name))
        .filter((path) => !owned.has(path))
    : [];
  const reason =
    stray.length === 0
      ? 'the output folder holds only the three deliberate failures'
      : `${stray.length} unexpected entry(ies) in test-results/selfcheck: ${stray.map((path) => relative(output, path)).join(', ')}`;
  return check(stray.length === 0, 'no output for passing tests', reason);
}

/**
 * The seven planned self-check tests, each found once by its title marker or file. Failure (d) switches core banking
 * and fails a step on purpose; (e) follows it and passes only if the group's reset left every service Normal.
 * @typedef {{ fresh?: Found | undefined, failA?: Found | undefined, failB?: Found | undefined, passC?: Found | undefined, keySteps?: Found | undefined, failD?: Found | undefined, passE?: Found | undefined }} Planned
 */

/**
 * @param {Found[]} tests
 * @returns {{ planned: Planned, lines: Check[] }} the planned tests, and one "present" check for each
 */
function findPlanned(tests) {
  const fresh = findOne(tests, 'fresh-stack self-check', (entry) => entry.file.endsWith('fresh-stack.selfcheck.ts'));
  const failA = findOne(tests, 'deliberate failure (a)', (entry) => entry.title.includes('deliberate failure (a)'));
  const failB = findOne(tests, 'deliberate failure (b)', (entry) => entry.title.includes('deliberate failure (b)'));
  const passC = findOne(tests, 'passing journey (c)', (entry) => entry.title.includes('passing journey (c)'));
  const keySteps = findOne(tests, 'key-step self-check', (entry) => entry.title.includes('key-step screenshots only on request'));
  const failD = findOne(tests, 'deliberate failure (d)', (entry) => entry.title.includes('deliberate failure (d)'));
  const passE = findOne(tests, 'fault-reset self-check (e)', (entry) => entry.title.includes('failure journey leaves every service normal (e)'));
  return {
    planned: {
      fresh: fresh.entry,
      failA: failA.entry,
      failB: failB.entry,
      passC: passC.entry,
      keySteps: keySteps.entry,
      failD: failD.entry,
      passE: passE.entry,
    },
    lines: [fresh.line, failA.line, failB.line, passC.line, keySteps.line, failD.line, passE.line],
  };
}

/**
 * Nothing besides the planned tests ran, and nothing but the three deliberate failures failed.
 * @param {Found[]} tests
 * @param {Planned} planned
 * @returns {Check[]}
 */
function checkNothingUnplanned(tests, planned) {
  const plannedTests = new Set(Object.values(planned).filter((entry) => entry !== undefined));
  const unplanned = tests.filter((entry) => !plannedTests.has(entry));
  const unplannedReason = unplanned.length === 0 ? 'only the seven planned tests ran' : `${unplanned.length} test(s) other than the planned ones ran`;
  const notPassed = tests.filter(
    (entry) => entry !== planned.failA && entry !== planned.failB && entry !== planned.failD && !passedAsExpected(entry),
  );
  const notPassedReason =
    notPassed.length === 0
      ? 'no test besides the three deliberate failures failed, timed out or was skipped'
      : `${notPassed.length} test(s) did not pass: ${notPassed.map(describeOutcome).join('; ')}`;
  return [
    check(unplanned.length === 0, 'no unplanned tests', unplannedReason),
    check(notPassed.length === 0, 'every other test passed', notPassedReason),
  ];
}

/**
 * The outcome of each planned test, and the evidence the failing ones kept.
 * @param {Planned} planned
 * @param {{ folderA?: string | undefined, folderB?: string | undefined, folderD?: string | undefined }} folders the output folders of the three deliberate failures
 * @returns {Check[]}
 */
function checkPlannedOutcomes(planned, folders) {
  const { fresh, failA, failB, passC, keySteps, failD, passE } = planned;
  const checks = [];
  if (fresh !== undefined) {
    checks.push(checkPassed('fresh-stack self-check', fresh, 'passed: the used stack was refused with the reset command and the case count stayed the same'));
  }
  if (keySteps !== undefined) {
    checks.push(checkPassed('key-step self-check', keySteps, 'passed: no key-step file without E2E_KEY_STEPS, the named file with it'));
  }
  if (failA !== undefined) {
    checks.push(checkFailedOnPurpose('deliberate failure (a)', failA), checkFailureEvidenceA(failA, folders.folderA));
  }
  if (failB !== undefined) {
    checks.push(checkFailedOnPurpose('deliberate failure (b)', failB), checkFailureEvidenceB(failB, folders.folderB));
  }
  if (passC !== undefined) {
    checks.push(checkPassingKeepsNothing(passC));
  }
  if (failD !== undefined) {
    checks.push(checkFailedOnPurpose('deliberate failure (d)', failD), checkFailureEvidenceA(failD, folders.folderD, 'deliberate failure (d)'));
  }
  if (passE !== undefined) {
    checks.push(
      checkPassed('fault-reset self-check (e)', passE, 'passed: the admin console showed every simulated service Normal after the failed journey'),
    );
  }
  return checks;
}

/**
 * The selfcheck mode's own checks.
 * @param {Run} run
 * @returns {{ checks: Check[], folderB: string | undefined }} folderB is the output folder of deliberate failure (b)
 */
function checkSelfcheck(run) {
  const { planned, lines } = findPlanned(run.tests);
  const folderA = planned.failA === undefined ? undefined : ownFolder(run.paths.output, planned.failA);
  const folderB = planned.failB === undefined ? undefined : ownFolder(run.paths.output, planned.failB);
  const folderD = planned.failD === undefined ? undefined : ownFolder(run.paths.output, planned.failD);
  const checks = [
    ...lines,
    ...checkNothingUnplanned(run.tests, planned),
    ...checkPlannedOutcomes(planned, { folderA, folderB, folderD }),
    checkNoStrayOutput(run.paths.output, [folderA, folderB, folderD]),
  ];
  return { checks, folderB };
}

// ---- no password in any kept evidence

/** @returns {string | undefined} */
function repositoryRoot() {
  let folder = E2E_ROOT;
  while (!existsSync(join(folder, 'pnpm-workspace.yaml'))) {
    const parent = dirname(folder);
    if (parent === folder) {
      return undefined;
    }
    folder = parent;
  }
  return folder;
}

/**
 * Read the way helpers/sign-in.ts does: the environment, else the repository's .env.example.
 * @returns {string | undefined}
 */
function demoPassword() {
  const fromEnv = process.env[PASSWORD_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== '') {
    return fromEnv;
  }
  const root = repositoryRoot();
  const example = root === undefined ? undefined : join(root, '.env.example');
  if (example === undefined || !existsSync(example)) {
    return undefined;
  }
  for (const line of readFileSync(example, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] === PASSWORD_VARIABLE) {
      const value = (match[2] ?? '').replace(/^(['"])(.*)\1$/, '$2');
      return value === '' ? undefined : value;
    }
  }
  return undefined;
}

// The shortest stable part of a shifted base64 form worth searching for: a shorter one would
// match unrelated text.
const MIN_SHIFTED_BASE64_CHARS = 8;

/**
 * The part of the base64 of a stream that holds the password at a given byte offset, and that
 * does not depend on the bytes around it.
 *
 * Base64 turns each 3 bytes into 4 characters. When the password follows `shift` (1 or 2) bytes
 * of a group, its first characters also carry bits of those unknown bytes, and its last
 * characters carry bits of whatever follows it. Those characters differ from one stream to the
 * next, so they are cut off: the first 2 (shift 1) or 3 (shift 2), and the last 3 or 2 when the
 * password does not end on a group boundary. What is left is the same in every stream. Shift 0
 * only cuts the tail. The password encoded on its own is searched whole as well, which is
 * exact when it stands alone. Empty when too little is left.
 * @param {string} password
 * @param {0 | 1 | 2} shift how many bytes of the same group come before the password
 * @returns {string}
 */
function shiftedBase64(password, shift) {
  const bytes = Buffer.concat([Buffer.alloc(shift), Buffer.from(password)]);
  const leadingChars = [0, 2, 3][shift] ?? 0;
  const trailingChars = [0, 3, 2][bytes.length % 3] ?? 0;
  const encoded = bytes.toString('base64');
  const stable = encoded.slice(leadingChars, encoded.length - trailingChars);
  return stable.length >= MIN_SHIFTED_BASE64_CHARS ? stable : '';
}

/**
 * The forms in which the password could be kept: as typed, inside a JSON string, inside a URL,
 * as an `application/x-www-form-urlencoded` body, and base64. Base64 is searched for at all
 * three byte alignments, so the password is found inside a longer base64 stream (a body, a
 * header) as well as encoded on its own. Hex and other encodings are not searched.
 * @param {string} password
 * @returns {Buffer[]}
 */
function passwordForms(password) {
  const forms = new Set([
    password,
    JSON.stringify(password).slice(1, -1),
    encodeURIComponent(password),
    new URLSearchParams({ p: password }).toString().slice(2),
    Buffer.from(password).toString('base64'),
    shiftedBase64(password, 0),
    shiftedBase64(password, 1),
    shiftedBase64(password, 2),
  ]);
  forms.delete('');
  return [...forms].map((form) => Buffer.from(form));
}

/**
 * @param {Buffer} buffer
 * @param {Buffer} needle
 * @returns {number} how many times the needle occurs, counting each place once (no overlaps)
 */
function countOccurrences(buffer, needle) {
  let count = 0;
  let at = buffer.indexOf(needle);
  while (at !== -1) {
    count += 1;
    at = buffer.indexOf(needle, at + needle.length);
  }
  return count;
}

/**
 * @param {Buffer} buffer
 * @param {Buffer[]} needles
 * @returns {number} how many times any needle occurs
 */
function countMatches(buffer, needles) {
  return needles.reduce((sum, needle) => sum + countOccurrences(buffer, needle), 0);
}

/** @returns {boolean} */
function unzipInstalled() {
  return spawnSync('unzip', ['-v'], { encoding: 'utf8' }).error === undefined;
}

/**
 * All the bytes of every entry of a zip, or undefined when `unzip` cannot open it.
 * @param {string} zipFile
 * @returns {Buffer | undefined}
 */
function unzipAll(zipFile) {
  const unzipped = spawnSync('unzip', ['-p', zipFile], { maxBuffer: UNZIP_MAX_BUFFER_BYTES });
  return unzipped.error !== undefined || unzipped.status !== 0 ? undefined : unzipped.stdout;
}

/**
 * Counts the matches in one file. A zip (by its first bytes, whatever its name) is also
 * opened and its entries searched; the zip's own bytes are searched too.
 * @param {string} file
 * @param {Buffer[]} needles
 * @returns {{ matches: number, couldOpen: boolean }} couldOpen is false when a zip could not be opened
 */
function searchFile(file, needles) {
  const bytes = readFileSync(file);
  const matches = countMatches(bytes, needles);
  if (!bytes.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
    return { matches, couldOpen: true };
  }
  const inside = unzipAll(file);
  if (inside === undefined) {
    return { matches, couldOpen: false };
  }
  return { matches: matches + countMatches(inside, needles), couldOpen: true };
}

/**
 * Searches every file under a folder, recursively, opening the zips.
 * @param {string} folder
 * @param {string} label how to name the folder in a problem
 * @param {Buffer[]} needles
 * @returns {Search}
 */
function searchFolder(folder, label, needles) {
  const files = listFiles(folder);
  let matches = 0;
  const problems = [];
  for (const file of files) {
    const found = searchFile(file, needles);
    matches += found.matches;
    if (!found.couldOpen) {
      problems.push(`${label}/${relative(folder, file)} could not be opened`);
    }
  }
  return { matches, files: files.length, problems };
}

/**
 * Everything under `test-results/<mode>/`: traces (opened), screenshots, error-context.md and the rest.
 * @param {RunPaths} paths
 * @param {Buffer[]} needles
 * @returns {Search}
 */
function searchOutputFolder(paths, needles) {
  return searchFolder(paths.output, `test-results/${paths.mode}`, needles);
}

/**
 * @param {RunPaths} paths
 * @param {Buffer[]} needles
 * @returns {Search}
 */
function searchJsonReport(paths, needles) {
  return { matches: countMatches(readFileSync(paths.reportJson), needles), files: 1, problems: [] };
}

/**
 * The report zip that Playwright 1.65 embeds in index.html: a <template> whose id is
 * "playwrightReportBase64" holds `data:application/zip;base64,<data>`. Undefined when it is
 * missing or is not a zip.
 * @param {string} html
 * @returns {Buffer | undefined}
 */
function embeddedReportZip(html) {
  const match = /<template[^>]*\bid=["']playwrightReportBase64["'][^>]*>\s*data:application\/zip;base64,([A-Za-z0-9+/=\s]+?)\s*<\/template>/.exec(html);
  if (match?.[1] === undefined) {
    return undefined;
  }
  const zip = Buffer.from(match[1].replace(/\s/g, ''), 'base64');
  return zip.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC) ? zip : undefined;
}

/**
 * Decodes the zip embedded in index.html and searches its entries. The zip goes through a
 * temporary file, because `unzip` cannot read a pipe; the file is removed afterwards.
 * @param {string} indexHtml
 * @param {Buffer[]} needles
 * @returns {{ matches: number, problem?: string }}
 */
function searchEmbeddedZip(indexHtml, needles) {
  const zip = embeddedReportZip(readFileSync(indexHtml, 'utf8'));
  if (zip === undefined) {
    return { matches: 0, problem: 'the zip embedded in the HTML report index.html could not be found or decoded' };
  }
  const scratch = mkdtempSync(join(tmpdir(), 'check-evidence-'));
  try {
    const zipFile = join(scratch, 'report.zip');
    writeFileSync(zipFile, zip);
    const inside = unzipAll(zipFile);
    if (inside === undefined || inside.length === 0) {
      return { matches: 0, problem: 'the zip embedded in the HTML report could not be opened' };
    }
    return { matches: countMatches(inside, needles) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * The HTML report folder `playwright-report/<mode>/`: every file in it, including `data/`
 * where the attachment copies are, with the zips opened; and the report zip embedded in index.html.
 * @param {RunPaths} paths
 * @param {Buffer[]} needles
 * @returns {Search}
 */
function searchHtmlReport(paths, needles) {
  const label = `playwright-report/${paths.mode}`;
  const indexHtml = join(paths.htmlReport, 'index.html');
  if (!existsSync(indexHtml)) {
    return { matches: 0, files: 0, problems: [`${label}/index.html is missing`] };
  }
  const folder = searchFolder(paths.htmlReport, label, needles);
  const embedded = searchEmbeddedZip(indexHtml, needles);
  const problems = embedded.problem === undefined ? folder.problems : [...folder.problems, embedded.problem];
  return { matches: folder.matches + embedded.matches, files: folder.files, problems };
}

/**
 * No kept file of the run holds the password, in any of its forms. Only counts are printed.
 * @param {RunPaths} paths
 * @param {Buffer[]} needles
 * @returns {Check}
 */
function checkNoPassword(paths, needles) {
  const name = 'no password in any kept evidence';
  const searches = [searchOutputFolder(paths, needles), searchJsonReport(paths, needles), searchHtmlReport(paths, needles)];
  const problems = searches.flatMap((search) => search.problems);
  if (problems.length > 0) {
    return check(false, name, problems.join('; '));
  }
  const matches = searches.reduce((sum, search) => sum + search.matches, 0);
  const [output, , html] = searches;
  const where = `${output?.files ?? 0} file(s) in test-results/${paths.mode}/, the JSON report, ${html?.files ?? 0} file(s) in playwright-report/${paths.mode}/ with its embedded report zip decoded`;
  return check(matches === 0, name, `${matches} password match(es) in ${where}`);
}

/**
 * Selfcheck (b): its error-context.md, if Playwright wrote one, holds no password.
 * @param {string | undefined} folderB
 * @param {Buffer[]} needles
 * @returns {Check}
 */
function checkErrorContextB(folderB, needles) {
  const name = 'deliberate failure (b) error context';
  const contexts = folderB === undefined ? [] : listFiles(folderB).filter((path) => path.endsWith('error-context.md'));
  if (contexts.length === 0) {
    return check(true, name, 'no error-context.md was kept');
  }
  const matches = contexts.reduce((sum, file) => sum + countMatches(readFileSync(file), needles), 0);
  return check(matches === 0, name, `${matches} password match(es) in ${contexts.length} error-context.md file(s)`);
}

/**
 * The password search and the checks that need the password. Fails closed when it cannot search.
 * @param {RunPaths} paths
 * @param {string | undefined} folderB
 * @returns {Check[]}
 */
function checkEvidenceHoldsNoPassword(paths, folderB) {
  const name = 'no password in any kept evidence';
  const password = demoPassword();
  if (password === undefined) {
    return [check(false, name, `${PASSWORD_VARIABLE} is not set in the environment or in .env.example, so there is nothing to search for`)];
  }
  if (!unzipInstalled()) {
    return [check(false, name, 'unzip is not installed, so traces and the HTML report cannot be opened: install it and rerun')];
  }
  const needles = passwordForms(password);
  const checks = [checkNoPassword(paths, needles)];
  if (paths.mode === 'selfcheck') {
    checks.push(checkErrorContextB(folderB, needles));
  }
  return checks;
}

// ---- the flow

/**
 * @param {string[]} argv the arguments after the script name
 * @returns {number} the process exit code
 */
function main(argv) {
  const mode = parseMode(argv);
  if (mode === undefined) {
    return printChecks([check(false, 'mode', `the mode must be one of ${MODES.join(' or ')}, or none for selfcheck`)]);
  }
  const paths = pathsFor(mode);
  const { data, failure } = readReport(paths);
  if (data === undefined) {
    // Fail closed (design D8): no report and no reason is still a failure, never an empty pass.
    return printChecks([failure ?? check(false, 'report', 'no report was read and no reason was given')]);
  }
  const run = { paths, data, tests: testsOf(data) };

  const checks = checkReportBasics(run);
  let folderB;
  if (mode === 'e2e') {
    checks.push(...checkE2eRun(run));
  } else {
    const selfcheck = checkSelfcheck(run);
    checks.push(...selfcheck.checks);
    folderB = selfcheck.folderB;
  }
  checks.push(...checkEvidenceHoldsNoPassword(paths, folderB));
  return printChecks(checks);
}

process.exitCode = main(process.argv.slice(2));
