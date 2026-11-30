import type { BookingExceptionRow, ApplicationSummary } from '@whitebank-lending-mvp/core/api';
import type * as ApiClient from '@/lib/api-client';

type ApiClientModule = typeof ApiClient;

/**
 * For page tests that mock `listApplications` and `listBookingExceptions`: adds a `listApplicationsPage` that answers
 * from those two mocks (looked up when it is called) with no next page, so the case list page, which now reads one
 * page at a time, still gets the rows each test set up.
 */
export function withListPage(client: ApiClientModule): ApiClientModule {
  const listApplicationsPage = async (request: { readonly view?: string | undefined }) => ({
    items: (request.view === undefined ? await client.listApplications() : await client.listBookingExceptions()) as readonly (ApplicationSummary | BookingExceptionRow)[],
    next: null,
  });
  return { ...client, listApplicationsPage: listApplicationsPage as ApiClientModule['listApplicationsPage'] };
}
