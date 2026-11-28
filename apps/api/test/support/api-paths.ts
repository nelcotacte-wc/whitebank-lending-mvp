import { API_V1_BASE_PATH } from '@whitebank-lending-mvp/core';
import type { TestApp } from './test-app';
import { bearer } from './tokens';

/** A business path under the current API version (ADR-005), e.g. v1('/applications'). */
export function v1(path: string): string {
  return `${API_V1_BASE_PATH}${path}`;
}

/**
 * The business path for `path` under the current API version, refusing a path without its leading
 * "/". It delegates to `v1`, so the version lives in one shared constant (ADR-005) and no test
 * writes a literal "/api/..." path.
 */
export function apiPath(path: string): string {
  if (!path.startsWith('/')) {
    throw new Error(`An API path starts with "/": ${path}`);
  }
  return v1(path);
}

/** GET of the staff console's landing data, which names the signed-in user and their role. */
export function getStaffHome(testApp: TestApp, token: string) {
  return testApp.http().get(apiPath('/backoffice/home')).set(bearer(token));
}
