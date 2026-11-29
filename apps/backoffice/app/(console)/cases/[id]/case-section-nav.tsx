import type { ApplicationDetail } from '@whitebank-lending-mvp/core/api';
import { LINK_CLASS } from '@whitebank-lending-mvp/ui';
import { SECTION_IDS } from './section-ids';
import { shownPanels } from './shown-panels';

export interface CaseSectionLink {
  /** The link's name. It never equals the name of another link on the case page. */
  readonly label: string;
  /** The id of the section heading the link jumps to. */
  readonly target: string;
}

/**
 * The sections of the case page that are present, in the order the nav lists them. A link points at the heading of the
 * first section of its kind that the case page renders, so a section that is absent is never linked. Which panels are
 * present comes from `shownPanels`, the same helper the page draws them from.
 */
export function caseSectionLinks(application: ApplicationDetail): readonly CaseSectionLink[] {
  const shown = shownPanels(application);
  const review = shown.recommendation
    ? SECTION_IDS.recommendation
    : shown.recheck
      ? SECTION_IDS.recheck
      : shown.approver
        ? SECTION_IDS.approver
        : shown.reviewHistory
          ? SECTION_IDS.review
          : null;
  const booking = shown.booking
    ? SECTION_IDS.booking
    : shown.bookingCheck
      ? SECTION_IDS.bookingCheck
      : shown.bookingFailure
        ? SECTION_IDS.bookingFailure
        : shown.disbursement
          ? SECTION_IDS.disbursement
          : null;
  const sections: readonly (CaseSectionLink | null)[] = [
    { label: 'Decision', target: SECTION_IDS.decision },
    review === null ? null : { label: 'Review', target: review },
    shown.offer ? { label: 'Offer', target: SECTION_IDS.offer } : null,
    booking === null ? null : { label: 'Booking', target: booking },
    shown.loanAccount !== null ? { label: 'Loan account', target: SECTION_IDS.loanAccount } : null,
    { label: 'History', target: SECTION_IDS.history },
  ];
  return sections.filter((section): section is CaseSectionLink => section !== null);
}

/** Links that jump to the sections of the case page that are present. */
export function CaseSectionNav({ application }: { readonly application: ApplicationDetail }) {
  return (
    <nav aria-label="Case sections">
      <ul role="list" className="flex flex-wrap gap-x-4 gap-y-1">
        {caseSectionLinks(application).map((section) => (
          <li key={section.label}>
            <a href={`#${section.target}`} className={LINK_CLASS}>
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
