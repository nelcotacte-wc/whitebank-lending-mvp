import { ApiProblem } from '@/lib/api-client';

/**
 * Runs an API call for a page and returns the API's refusal instead of throwing it, so the page can
 * show it (problemView). Anything that is not an API refusal is a bug and still reaches the error boundary.
 */
export async function loadOrProblem<T>(load: () => Promise<T>): Promise<T | ApiProblem> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error;
    }
    throw error;
  }
}
