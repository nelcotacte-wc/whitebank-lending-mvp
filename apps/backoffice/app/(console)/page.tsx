import { redirect } from 'next/navigation';

/**
 * The console's root address opens the first page, the case list, for every staff role. The console frame has
 * already read the session and drawn its failure views; there is no landing page (role-access "The console's root
 * address opens the first page", design D2).
 */
export default function ConsoleRootPage(): never {
  redirect('/cases');
}
