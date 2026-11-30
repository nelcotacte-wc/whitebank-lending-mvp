import { LINK_CLASS } from '../primitives/link-class';
import { cn } from '../lib/cn';

export interface PageLinksProps {
  /** The address of the next, older page. When it is missing, "Show older cases" is not drawn. */
  readonly olderHref?: string | undefined;
  /** The address of the newest page. Set it on any page after the first; when missing, "Back to newest" is not drawn. */
  readonly newestHref?: string | undefined;
  readonly className?: string;
}

/**
 * The paging links under a list of cases: "Show older cases" and "← Back to newest". Each is a plain link, 44 px tall,
 * and they wrap at phone width. There is no total and no page number. Nothing is drawn when neither link applies.
 */
export function PageLinks({ olderHref, newestHref, className }: PageLinksProps) {
  if (olderHref === undefined && newestHref === undefined) {
    return null;
  }
  return (
    <nav aria-label="Case pages" className={cn('flex flex-wrap items-center gap-x-6 gap-y-1', className)}>
      {newestHref !== undefined ? (
        <a href={newestHref} className={LINK_CLASS}>
          <span aria-hidden="true" className="mr-1.5">
            ←{' '}
          </span>
          Back to newest
        </a>
      ) : null}
      {olderHref !== undefined ? (
        <a href={olderHref} className={LINK_CLASS}>
          Show older cases
        </a>
      ) : null}
    </nav>
  );
}
