import { ApiProblem, getConsoleHome, listApplications } from '@/lib/api-client';
import { loadOrProblem } from '@/lib/load-or-problem';
import { CaseListView } from './case-list-view';
import { problemView } from '../problem-view';

/** The API decides which cases this role may list; the page only shows them. */
export default async function CasesPage() {
  const result = await loadOrProblem(async () => {
    const [cases, home] = await Promise.all([listApplications(), getConsoleHome()]);
    return { cases, home };
  });
  if (result instanceof ApiProblem) {
    return problemView(result, '/cases');
  }
  return <CaseListView cases={result.cases} role={result.home.user.role} />;
}
