import { ConsoleLogger } from '@nestjs/common';

/** One JSON object per log line: a constant message plus fields, easy to filter and never a free-text dump. */
export function createAppLogger(): ConsoleLogger {
  return new ConsoleLogger({ json: true });
}

/** What is safe to log about a failure: its name and message, plus the code when the message is empty. Never the object. */
export function describeError(error: unknown): { errorName: string; errorMessage: string } {
  if (!(error instanceof Error)) {
    return { errorName: 'NonError', errorMessage: typeof error };
  }
  const code = (error as { code?: unknown }).code;
  const suffix = error.message === '' && typeof code === 'string' ? code : '';
  return { errorName: error.name, errorMessage: `${error.message}${suffix}` };
}
