import type { FieldError, ProblemDetails } from '../api/contracts';
import { PROBLEMS, type ProblemCode, problemType } from '../api/problem-codes';

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

interface ProblemInput {
  readonly code: ProblemCode;
  readonly detail: string;
  readonly instance: string;
  readonly requestId: string;
  readonly errors?: readonly FieldError[] | undefined;
  readonly openApplicationId?: string | undefined;
}

export function buildProblem(input: ProblemInput): ProblemDetails {
  const definition = PROBLEMS[input.code];
  return {
    type: problemType(input.code),
    title: definition.title,
    status: definition.status,
    detail: input.detail,
    instance: input.instance,
    code: input.code,
    requestId: input.requestId,
    ...(input.errors ? { errors: input.errors } : {}),
    ...(input.openApplicationId ? { openApplicationId: input.openApplicationId } : {}),
  };
}
