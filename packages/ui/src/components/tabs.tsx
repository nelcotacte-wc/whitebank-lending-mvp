import type { ComponentType, ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface TabItem {
  readonly label: string;
  readonly href: string;
}

/** The link component to draw each tab with, so an app can pass its router's `Link`. */
export type TabLinkComponent = ComponentType<{ href: string; className?: string; 'aria-current'?: 'page'; children?: ReactNode }>;

export interface TabsProps {
  /** The accessible name of the navigation, for example "Case list views". */
  readonly label: string;
  readonly tabs: readonly TabItem[];
  /** The `href` of the tab that is open. */
  readonly activeHref: string;
  readonly linkComponent?: TabLinkComponent;
  readonly className?: string;
}

/** The look of a tab link, shared with the case page's section bar. */
export const TAB_CLASS =
  'inline-flex min-h-touch items-center whitespace-nowrap px-3.5 text-[0.906rem] focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

export const TAB_ACTIVE_CLASS = 'font-extrabold text-foreground shadow-[inset_0_-3px_0_var(--color-primary)]';
export const TAB_IDLE_CLASS = 'font-semibold text-muted-foreground hover:text-foreground';

function DefaultLink({ children, ...rest }: { href: string; className?: string; 'aria-current'?: 'page'; children?: ReactNode }) {
  return <a {...rest}>{children}</a>;
}

/** Links styled as tabs: each is its own page load, so the page, not the client, decides what is listed. */
export function Tabs({ label, tabs, activeHref, linkComponent, className }: TabsProps) {
  const TabLink = linkComponent ?? DefaultLink;
  return (
    <nav aria-label={label} className={className}>
      <ul role="list" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map((tab) => {
          const active = tab.href === activeHref;
          return (
            <li key={tab.href}>
              <TabLink
                href={tab.href}
                {...(active ? { 'aria-current': 'page' as const } : {})}
                className={cn(
                  TAB_CLASS,
                  active ? TAB_ACTIVE_CLASS : TAB_IDLE_CLASS,
                )}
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
