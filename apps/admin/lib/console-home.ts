import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cache } from 'react';
import { ApiProblem, getConsoleHome } from './api-client';

/**
 * The signed-in user's console home, read once per server render. The API's refusal is returned, not thrown;
 * anything that is not an API refusal is a bug and is still thrown.
 */
export const loadConsoleHome: () => Promise<ConsoleHome | ApiProblem> = cache(async () => {
  try {
    return await getConsoleHome();
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error;
    }
    throw error;
  }
});
