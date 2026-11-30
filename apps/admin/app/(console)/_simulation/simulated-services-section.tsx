import type { ReactNode } from 'react';
import {
  type SimulatedServiceModeChangeView,
  type SimulatedServiceModesView,
  type SimulatedServiceModeView,
  ROLE_LABELS,
} from '@whitebank-lending-mvp/core/api';
import { Alert, Badge, formatInstant } from '@whitebank-lending-mvp/ui';
import { ModePill } from './mode-pill';
import { SimulatedServiceCard } from './simulated-service-card';
import {
  NO_MODE_CHANGES,
  NO_SIMULATED_SERVICES,
  SIMULATION_CONTROLS_OFF,
  SIMULATION_CONTROLS_OFF_DETAIL,
  START_UP_ACTOR,
  servicePhrase,
} from './simulated-service-text';

/** Why a part of the section could not be loaded: the API's own sentence, and its request id when it sent one. */
export interface SectionProblem {
  readonly detail: string;
  readonly requestId?: string | undefined;
}

export interface SimulatedServicesSectionProps {
  readonly modes: SimulatedServiceModesView | SectionProblem;
  /** The recent changes, newest first, or why they could not be loaded. */
  readonly changes: readonly SimulatedServiceModeChangeView[] | SectionProblem;
}

const HEADING_ID = 'simulated-services-heading';
const CHANGES_HEADING_ID = 'simulated-service-changes-heading';

/** Tells a section's problem from its data. */
export function isProblem(value: unknown): value is SectionProblem {
  return typeof value === 'object' && value !== null && 'detail' in value;
}

/** The section's region and its heading, shared by the on-state and the off-state. */
function SectionFrame({ children }: { readonly children: ReactNode }) {
  return (
    <section aria-labelledby={HEADING_ID} className="flex w-full flex-col gap-4">
      <h2 id={HEADING_ID} className="font-display text-xl font-bold leading-tight">
        Simulated services
      </h2>
      {children}
    </section>
  );
}

function ProblemAlert({ problem }: { readonly problem: SectionProblem }) {
  return (
    <Alert variant="destructive">
      {problem.detail}
      {problem.requestId ? (
        <span className="mt-1 block break-all text-sm">
          Request id: <code>{problem.requestId}</code>
        </span>
      ) : null}
    </Alert>
  );
}

function ChangeList({ changes, names }: { readonly changes: readonly SimulatedServiceModeChangeView[]; readonly names: Readonly<Record<string, string>> }) {
  if (changes.length === 0) {
    return <p className="text-sm text-muted-foreground">{NO_MODE_CHANGES}</p>;
  }
  return (
    <ol role="list" className="flex flex-col">
      {changes.map((change) => (
        <li key={change.id} className="flex flex-col gap-1.5 border-t border-secondary px-0 py-3.5 first:border-t-0 md:flex-row md:flex-wrap md:items-center md:gap-x-5 md:gap-y-2">
          <p className="break-words text-sm font-bold md:flex-[1_1_12rem]">{names[change.service] ?? servicePhrase(change.service)}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm md:flex-[1_1_16rem]">
            <ModePill mode={change.fromMode} />
            <span aria-hidden="true">→</span>
            <span className="sr-only">to</span>
            <ModePill mode={change.toMode} />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold md:flex-[1_1_13rem]">
            {change.changedBy === null ? (
              <span className="min-w-0 break-words">{START_UP_ACTOR}</span>
            ) : (
              <>
                <span className="min-w-0 break-words">{change.changedBy.displayName}</span>
                <Badge>{ROLE_LABELS[change.changedBy.role]}</Badge>
              </>
            )}
          </div>
          <time dateTime={change.changedAt} className="font-mono text-[0.781rem] text-muted-foreground md:flex-none">
            {formatInstant(change.changedAt)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/**
 * The "Simulated services" section of the console landing page: a card per service with its mode control, and the
 * recent mode changes. It renders inside the landing view's main landmark; the warning for a service that is not
 * in normal mode sits at the top of the page (`NonNormalWarning`). Every service is labelled simulated. One
 * column on a phone, two from the `md` breakpoint.
 */
export function SimulatedServicesSection({ modes, changes }: SimulatedServicesSectionProps) {
  const services: readonly SimulatedServiceModeView[] = isProblem(modes) ? [] : modes.services;
  const names = Object.fromEntries(services.map((service) => [service.service, service.name]));
  return (
    <SectionFrame>
      {isProblem(modes) ? (
        <ProblemAlert problem={modes} />
      ) : (
        <>
          {services.length === 0 ? (
            <p className="text-sm text-muted-foreground">{NO_SIMULATED_SERVICES}</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {services.map((service) => (
                <SimulatedServiceCard key={service.service} service={service} />
              ))}
            </div>
          )}
          <section aria-labelledby={CHANGES_HEADING_ID} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5 shadow-card">
            <h3 id={CHANGES_HEADING_ID} className="font-display text-[19px] font-semibold leading-tight">
              Recent mode changes
            </h3>
            {isProblem(changes) ? <ProblemAlert problem={changes} /> : <ChangeList changes={changes} names={names} />}
          </section>
        </>
      )}
    </SectionFrame>
  );
}

/**
 * The section while the API serves no simulation controls: the same heading, where the services would be, and one
 * polite status note. No service cards, no recent changes (and `NonNormalWarning` is simply not rendered).
 */
export function SimulatedServicesOff() {
  return (
    <SectionFrame>
      <Alert>
        {SIMULATION_CONTROLS_OFF}
        <span className="mt-1 block">{SIMULATION_CONTROLS_OFF_DETAIL}</span>
      </Alert>
    </SectionFrame>
  );
}
