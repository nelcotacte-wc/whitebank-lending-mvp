import { API_V1_BASE_PATH } from '@whitebank-lending-mvp/core';

/** A business path under the current API version (ADR-005), e.g. v1('/applications'). */
export function v1(path: string): string {
  return `${API_V1_BASE_PATH}${path}`;
}
