import type { ComponentType, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { TAB_ACTIVE_CLASS, TAB_CLASS, TAB_IDLE_CLASS } from './tabs';

/** The four tabs of the case page, in the order they are shown. */
export const CASE_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'decision', label: 'Decision' },
  { key: 'record', label: 'Decision record' },
  { key: 'history', label: 'History' },
] as const;

export type CaseTabKey = (typeof CASE_TABS)[number]['key'];

export const DEFAULT_CASE_TAB: CaseTabKey = 'overview';

/** The tab a `?tab=` value opens: the four known values, and Overview for anything else. */
export function caseTabFromParam(value: string | readonly string[] | undefined): CaseTabKey {
  const first = typeof value === 'string' ? value : value?.[0];
  return CASE_TABS.find((tab) => tab.key === first)?.key ?? DEFAULT_CASE_TAB;
}

type CaseTabLinkProps = {
  href: string;
  className?: string;
  'aria-current'?: 'page';
  children?: ReactNode;
};

/** The link component to draw each tab with, so an app can pass its router's `Link`. */
export type CaseTabLinkComponent = ComponentType<CaseTabLinkProps>;

export interface CaseTabsProps {
  /** The tab that is open. */
  readonly active: CaseTabKey;
  /** The case page's path, for example `/cases/<id>`; each tab links to it with `?tab=<name>`. */
  readonly basePath: string;
  readonly linkComponent?: CaseTabLinkComponent;
  readonly className?: string;
}

function DefaultLink({ children, ...rest }: CaseTabLinkProps) {
  return <a {...rest}>{children}</a>;
}

/**
 * The section links under the case header. Each is a plain link in a navigation landmark (not an ARIA tab widget, as each opens its own page) to its own address, so the server renders the open
 * tab and no script is needed. The tabs wrap onto a second row when they are wider than the screen, so the page
 * never scrolls sideways and no tab is hidden behind a scroll.
 */
export function CaseTabs({ active, basePath, linkComponent, className }: CaseTabsProps) {
  const TabLink = linkComponent ?? DefaultLink;
  return (
    <nav aria-label="Case sections" className={cn('min-w-0', className)}>
      <ul role="list" className="flex min-w-0 flex-wrap gap-x-0.5 border-b border-border">
        {CASE_TABS.map((tab) => {
          const open = tab.key === active;
          return (
            <li key={tab.key}>
              <TabLink
                href={`${basePath}?tab=${tab.key}`}
                {...(open ? { 'aria-current': 'page' as const } : {})}
                className={cn(TAB_CLASS, open ? TAB_ACTIVE_CLASS : TAB_IDLE_CLASS)}
              >
                {tab.label}
              </TabLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
