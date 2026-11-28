/**
 * Where the API is mounted (ADR-005). Business endpoints live under the versioned base path;
 * health and docs carry no version. A v2 would add `API_V2_BASE_PATH` and leave this one as it is.
 */
export const API_PREFIX = 'api';
export const API_DEFAULT_VERSION = '1';

export const API_V1_BASE_PATH = `/${API_PREFIX}/v${API_DEFAULT_VERSION}` as const;

/** Unversioned, so a probe keeps working across versions. */
export const API_HEALTH_PATH = `/${API_PREFIX}/health` as const;
export const API_DOCS_PATH = `/${API_PREFIX}/docs` as const;
