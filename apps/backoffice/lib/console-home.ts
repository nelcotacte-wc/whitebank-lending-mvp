import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cache } from 'react';
import { type ApiProblem, getConsoleHome } from './api-client';
import { loadOrProblem } from './load-or-problem';

/**
 * The signed-in user's console home, read once per server render: the console frame and a page that needs the role
 * both call this, and React's `cache` makes them share one GET /backoffice/home. The API's refusal is returned, not thrown.
 */
export const loadConsoleHome: () => Promise<ConsoleHome | ApiProblem> = cache(() => loadOrProblem(() => getConsoleHome()));
