import { API_DEFAULT_VERSION, API_DOCS_PATH, API_HEALTH_PATH, API_PREFIX, API_V1_BASE_PATH } from './api-paths';

describe('API paths', () => {
  it('puts business endpoints under /api/v1', () => {
    expect(API_V1_BASE_PATH).toBe('/api/v1');
  });

  it('builds the v1 base path from the prefix and the default version', () => {
    expect(API_V1_BASE_PATH).toBe(`/${API_PREFIX}/v${API_DEFAULT_VERSION}`);
  });

  it('keeps health and docs unversioned', () => {
    expect(API_HEALTH_PATH).toBe('/api/health');
    expect(API_DOCS_PATH).toBe('/api/docs');
  });
});
