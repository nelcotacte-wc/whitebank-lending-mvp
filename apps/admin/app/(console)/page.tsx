import { ErrorView, LandingView, NotAllowedView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import {
  HTTP_STATUS,
  ProblemCode,
  type SimulatedServiceModeChangeView,
  type SimulatedServiceModesView,
} from '@whitebank-lending-mvp/core/api';
import { redirect } from 'next/navigation';
import { ApiProblem, getConsoleHome, getSimulatedServiceModeChanges, getSimulatedServices } from '@/lib/api-client';
import { signOutAction } from './actions';
import {
  MODE_CHANGES_NOT_LOADED,
  NonNormalWarning,
  type SectionProblem,
  SimulatedServicesOff,
  SimulatedServicesSection,
} from './_simulation';

async function load<Value>(read: () => Promise<Value>): Promise<Value | ApiProblem> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error;
    }
    throw error;
  }
}

/** A 401 sends the user to sign in again, wherever on the page it came from. */
function endSessionIfOver(problem: ApiProblem): void {
  if (problem.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(problem.code)}`);
  }
}

function sectionProblemOf(problem: ApiProblem): SectionProblem {
  return { detail: problem.detail, requestId: problem.requestId };
}

type SimulatedServicesLoad =
  | { readonly off: true }
  | {
      readonly off: false;
      readonly modes: SimulatedServiceModesView | SectionProblem;
      readonly changes: readonly SimulatedServiceModeChangeView[] | SectionProblem;
    };

/** The API answers 404 NOT_FOUND to the modes list when the simulation controls are off (the route is not served). */
function isControlsOff(problem: ApiProblem): boolean {
  return problem.status === HTTP_STATUS.NotFound && problem.code === ProblemCode.NotFound;
}

/**
 * The simulated services, loaded for the section. The modes list comes first: when the API says the controls are off,
 * nothing else is asked for. A failure here shows inside the section and leaves the landing view as it is. When the
 * modes fail, the section shows the API's own sentence (for a refused role as well as for an outage); when only the
 * recent changes fail, it shows the fixed MODE_CHANGES_NOT_LOADED sentence.
 */
async function loadSimulatedServices(): Promise<SimulatedServicesLoad> {
  const modes = await load(getSimulatedServices);
  if (modes instanceof ApiProblem && isControlsOff(modes)) {
    return { off: true };
  }
  const changes = await load(getSimulatedServiceModeChanges);
  for (const result of [modes, changes]) {
    if (result instanceof ApiProblem) {
      endSessionIfOver(result);
    }
  }
  return {
    off: false,
    modes: modes instanceof ApiProblem ? sectionProblemOf(modes) : modes,
    changes: changes instanceof ApiProblem ? { detail: MODE_CHANGES_NOT_LOADED, requestId: changes.requestId } : changes,
  };
}

/** The API decides what this user may see; the page only reflects the answer. */
export default async function LandingPage() {
  const result = await load(getConsoleHome);
  if (!(result instanceof ApiProblem)) {
    const simulated = await loadSimulatedServices();
    if (simulated.off) {
      return (
        <LandingView home={result} signOutAction={signOutAction}>
          <SimulatedServicesOff />
        </LandingView>
      );
    }
    return (
      <LandingView home={result} signOutAction={signOutAction} notice={<NonNormalWarning modes={simulated.modes} />}>
        <SimulatedServicesSection modes={simulated.modes} changes={simulated.changes} />
      </LandingView>
    );
  }
  endSessionIfOver(result);
  if (result.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={result.detail} />;
  }
  return <ErrorView detail={result.detail} requestId={result.requestId} />;
}
