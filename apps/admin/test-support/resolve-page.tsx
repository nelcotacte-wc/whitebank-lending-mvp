import type { ReactElement, ReactNode } from 'react';

/**
 * A page that returns `<AsyncComponent />` is not rendered by Testing Library (it cannot await a server component), so
 * the test awaits the page, then the async component it returned, and renders what that draws. A redirect or a
 * refusal thrown inside the component still surfaces here as the test's rejection.
 */
export function resolvePage(page: () => ReactElement): Promise<ReactNode> {
  const element = page();
  const component = element.type as (props: unknown) => Promise<ReactNode>;
  return component(element.props);
}
