import {
  ProblemCode,
  SIMULATED_SERVICE_MODE_MESSAGES,
  type SimulatedServiceModeChangeView,
  type SimulatedServiceModeName,
  type SimulatedServiceModeServiceName,
  type SimulatedServiceModeView,
} from '@whitebank-lending-mvp/core/api';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

// Scenarios of simulated-service-modes (the admin console shows each simulated service's mode, and switches it after
// confirmation), driven through the real landing page and the real Server Action. Only the API client and the
// Next.js runtime are faked. A revalidation re-renders the page, which the tests do by rendering it again.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url);
    }),
    revalidatePath: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: nav.revalidatePath }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  getSimulatedServices: vi.fn(),
  getSimulatedServiceModeChanges: vi.fn(),
  setSimulatedServiceMode: vi.fn(),
}));

import {
  ApiProblem,
  getConsoleHome,
  getSimulatedServiceModeChanges,
  getSimulatedServices,
  setSimulatedServiceMode,
} from '@/lib/api-client';
import { setSimulatedServiceModeAction } from './actions';
import { SimulatedServiceCard } from './simulated-service-card';
import LandingPage from '../page';

const homeMock = vi.mocked(getConsoleHome);
const servicesMock = vi.mocked(getSimulatedServices);
const changesMock = vi.mocked(getSimulatedServiceModeChanges);
const setModeMock = vi.mocked(setSimulatedServiceMode);

const LEO = { userId: 'u-leo', displayName: 'Leo Santiago', role: 'tenant_admin' as const };

const BUREAU = 'Simulated Credit Bureau';
const CORE = 'Simulated core banking';

const NAMES: Readonly<Record<SimulatedServiceModeServiceName, string>> = {
  credit_bureau: BUREAU,
  kyc_aml: 'Simulated KYC/AML Service',
  e_signature: 'Simulated e-signature',
  core_banking: CORE,
  disbursement: 'Simulated disbursement',
};
const ORDER: readonly SimulatedServiceModeServiceName[] = ['credit_bureau', 'kyc_aml', 'e_signature', 'core_banking', 'disbursement'];

function allowedModesOf(service: SimulatedServiceModeServiceName): readonly SimulatedServiceModeName[] {
  return service === 'core_banking' ? ['normal', 'outage', 'timeout', 'timeout_after_commit'] : ['normal', 'outage', 'timeout'];
}

/** The five services, every one in `normal` unless the test says otherwise. */
function servicesWith(modes: Partial<Record<SimulatedServiceModeServiceName, SimulatedServiceModeName>> = {}): SimulatedServiceModeView[] {
  return ORDER.map((service) => ({
    service,
    name: NAMES[service],
    simulated: true,
    mode: modes[service] ?? 'normal',
    startUpMode: 'normal',
    allowedModes: allowedModesOf(service),
    lastChange: null,
  }));
}

function change(overrides: Partial<SimulatedServiceModeChangeView> & Pick<SimulatedServiceModeChangeView, 'id'>): SimulatedServiceModeChangeView {
  return {
    service: 'credit_bureau',
    fromMode: 'normal',
    toMode: 'outage',
    source: 'tenant_admin',
    changedAt: '2026-11-28T06:00:00.000Z',
    changedBy: LEO,
    ...overrides,
  };
}

function apiState(modes: Partial<Record<SimulatedServiceModeServiceName, SimulatedServiceModeName>>, changes: SimulatedServiceModeChangeView[] = []): void {
  servicesMock.mockResolvedValue({ services: servicesWith(modes) });
  changesMock.mockResolvedValue(changes);
}

/** Stands in for the console's error.tsx boundary, which Next.js puts around the page. */
class PageBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <p>The page failed to load.</p> : this.props.children;
  }
}

async function renderPage() {
  return render(await LandingPage());
}

/** Renders the page again, as Next.js does after `revalidatePath`. */
async function rerenderPage(): Promise<void> {
  cleanup();
  await renderPage();
}

/** The warning at the top of the page: a polite notice (role "status"), not an error alert. */
function warningOf(): HTMLElement {
  const warning = screen
    .getAllByRole('status')
    .find((element) => element.textContent?.includes('Simulated services are not working normally.'));
  if (!warning) {
    throw new Error('The warning for a service that is not normal is not on the page.');
  }
  return warning;
}

function cardOf(name: string): HTMLElement {
  return screen.getByRole('group', { name });
}

function chooseMode(name: string, mode: SimulatedServiceModeName): void {
  fireEvent.change(within(cardOf(name)).getByRole('combobox'), { target: { value: mode } });
}

function apply(name: string): void {
  fireEvent.click(within(cardOf(name)).getByRole('button', { name: /^Apply/ }));
}

function optionsOf(name: string): string[] {
  return within(within(cardOf(name)).getByRole('combobox')).getAllByRole('option').map((option) => option.textContent ?? '');
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function allClasses(container: HTMLElement): string[] {
  return [...container.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '');
}

beforeEach(() => {
  homeMock.mockReset().mockResolvedValue({
    user: { id: LEO.userId, displayName: LEO.displayName, role: 'tenant_admin' },
    console: 'admin',
    available: [],
    upcoming: [],
  });
  servicesMock.mockReset();
  changesMock.mockReset();
  setModeMock.mockReset();
  nav.redirect.mockClear();
  nav.revalidatePath.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('simulated-service-modes: the admin console shows each simulated service\'s mode', () => {
  describe('Scenario: Leo sees a service left in outage', () => {
    beforeEach(() => apiState({ credit_bureau: 'outage' }));

    it('shows the credit bureau\'s mode "Outage" as a warning, with its "Simulated" label', async () => {
      await renderPage();

      const bureau = cardOf(BUREAU);
      expect(within(bureau).getByText('Simulated')).toBeVisible();
      const pill = within(bureau).getByText('Outage', { selector: '[data-tone]' });
      expect(pill).toBeVisible();
      expect(pill).toHaveAttribute('data-tone', 'attention');
      // The attention tone is the warning-soft pair since AIM-28 (console-ux), matching "shown as a warning".
      expect(pill.className).toContain('bg-warning-soft');
    });

    it('warns at the top that the simulated credit bureau is in outage, and names no other service', async () => {
      await renderPage();

      const warning = warningOf();
      expect(warning).toHaveTextContent('The simulated credit bureau is in outage mode.');
      expect(within(warning).getAllByRole('listitem')).toHaveLength(1);
      // The warning is the first thing in the page, above the page heading (and so above the section).
      expect(warning.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(warning.compareDocumentPosition(cardOf(BUREAU)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows every other service as "Normal" in a neutral pill, each with its "Simulated" label and its start-up mode', async () => {
      await renderPage();

      for (const name of [NAMES.kyc_aml, NAMES.e_signature, CORE, NAMES.disbursement]) {
        const card = cardOf(name);
        expect(within(card).getByText('Simulated')).toBeVisible();
        expect(within(card).getByText('Normal', { selector: '[data-tone]' })).toHaveAttribute('data-tone', 'neutral');
        expect(card).toHaveTextContent('Starts as: Normal');
      }
      expect(cardOf(BUREAU)).toHaveTextContent('Starts as: Normal');
    });

    it('shows no warning at the top when every service is Normal', async () => {
      apiState({});

      await renderPage();

      expect(screen.queryByText(/is in/)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('names each service that is not Normal, in words, when more than one is', async () => {
      apiState({ credit_bureau: 'outage', core_banking: 'timeout_after_commit' });

      await renderPage();

      const warning = warningOf();
      expect(warning).toHaveTextContent('The simulated credit bureau is in outage mode.');
      expect(warning).toHaveTextContent('The simulated core banking is in timeout-after-commit mode.');
    });

    it('keeps the page header and puts the services below it', async () => {
      await renderPage();

      expect(screen.getByText('Tenant administrator · Leo Santiago')).toBeVisible();
      expect(screen.getByRole('heading', { level: 1, name: 'Simulated services' })).toBeVisible();
      expect(screen.getAllByRole('heading', { level: 2, name: 'Simulated services' })).toHaveLength(1);
    });
  });

  describe('the recent mode changes', () => {
    it('lists them newest first with service, from, to, when and who (user name and role, or "API start-up")', async () => {
      apiState({ credit_bureau: 'outage' }, [
        change({ id: 'c-3', toMode: 'outage', changedAt: '2026-11-28T06:30:00.000Z' }),
        change({ id: 'c-2', service: 'core_banking', fromMode: 'timeout_after_commit', toMode: 'normal', changedAt: '2026-11-28T06:10:00.000Z' }),
        change({ id: 'c-1', service: 'core_banking', fromMode: 'timeout', toMode: 'timeout', source: 'start_up', changedBy: null, changedAt: '2026-11-28T05:00:00.000Z' }),
      ]);

      await renderPage();

      const items = screen.getAllByRole('listitem').filter((item) => item.closest('ol') !== null);
      expect(items).toHaveLength(3);
      expect(items[0]).toHaveTextContent(BUREAU);
      expect(items[0]).toHaveTextContent('Normal');
      expect(items[0]).toHaveTextContent('Outage');
      expect(items[0]).toHaveTextContent('Leo Santiago');
      expect(items[0]).toHaveTextContent('Tenant administrator');
      expect(items[0]?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:30:00.000Z');
      expect(items[0]?.querySelector('time')).toHaveTextContent('(Manila)');
      expect(items[1]).toHaveTextContent(CORE);
      expect(items[1]).toHaveTextContent('Timeout after commit');
      expect(items[2]).toHaveTextContent('API start-up');
      expect(items[2]).not.toHaveTextContent('Leo Santiago');
    });

    it('says no simulated services are available, instead of an empty grid, when the API lists none', async () => {
      servicesMock.mockResolvedValue({ services: [] });
      changesMock.mockResolvedValue([]);

      await renderPage();

      expect(screen.getByText('No simulated services are available.')).toBeVisible();
      expect(screen.queryByRole('group')).not.toBeInTheDocument();
    });

    it('says there are no changes yet when none are recorded', async () => {
      apiState({});

      await renderPage();

      expect(screen.getByText('No mode changes yet.')).toBeVisible();
    });

    it('keeps the cards and says the changes could not be loaded when only that request fails', async () => {
      servicesMock.mockResolvedValue({ services: servicesWith({}) });
      changesMock.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

      await renderPage();

      expect(screen.getByText('The recent changes could not be loaded. Reload the page to try again.')).toBeVisible();
      expect(cardOf(BUREAU)).toBeVisible();
    });
  });

  describe('when the modes cannot be read', () => {
    it('shows the API\'s message inside the section for a 403 and keeps the page header', async () => {
      const detail = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';
      servicesMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, detail));
      changesMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, detail));

      await renderPage();

      expect(screen.getByRole('alert')).toHaveTextContent(detail);
      expect(screen.queryByRole('group')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Simulated services' })).toBeVisible();
    });

    it('shows the API\'s message and request id for a 503 and offers no controls', async () => {
      const failure = new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', { requestId: 'req-9' });
      servicesMock.mockRejectedValue(failure);
      changesMock.mockRejectedValue(failure);

      await renderPage();

      expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
      expect(screen.getByRole('alert')).toHaveTextContent('req-9');
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });

    it('sends a 401 to /session/end like the rest of the page', async () => {
      servicesMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session expired.'));
      changesMock.mockResolvedValue([]);

      await expect(LandingPage()).rejects.toMatchObject({ url: '/session/end?reason=expired' });
    });
  });
});

describe('console-ux: The Simulated services page says what the controls are for', () => {
  const INTRO =
    'These are simulation controls for demos and testing only. They are turned off in production (SIM_CONTROLS_ENABLED).';

  describe('Scenario: The intro is shown with the controls on', () => {
    it('shows the line under the page header and above the service cards', async () => {
      apiState({});

      await renderPage();

      const intro = screen.getByText(INTRO);
      const heading = screen.getByRole('heading', { level: 1, name: 'Simulated services' });
      const section = screen.getByRole('region', { name: 'Simulated services' });
      expect(heading.compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(intro.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('Scenario: The intro is shown with the controls off', () => {
    it('shows the same line above the controls-off note', async () => {
      servicesMock.mockRejectedValue(new ApiProblem(404, ProblemCode.NotFound, 'Not found.'));

      await renderPage();

      const intro = screen.getByText(INTRO);
      const note = screen.getByText('Simulation controls are off in this environment.');
      expect(intro.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('Scenario: The intro is not an alert', () => {
    it.each([
      ['on', () => apiState({})],
      ['off', () => servicesMock.mockRejectedValue(new ApiProblem(404, ProblemCode.NotFound, 'Not found.'))],
    ])('is plain text outside any alert or status element with the controls %s', async (_state, arrange) => {
      arrange();

      await renderPage();

      const intro = screen.getByText(INTRO);
      expect(intro.tagName).toBe('P');
      expect(intro.closest('[role="alert"], [role="status"]')).toBeNull();
    });
  });
});

describe('simulated-service-modes: one setting switches the simulation controls off', () => {
  const OFF_NOTE = 'Simulation controls are off in this environment.';
  const OFF_DETAIL =
    'Each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here.';
  const NOT_FOUND = new ApiProblem(404, ProblemCode.NotFound, 'Not found.');

  describe('Scenario: Controls off, the admin console says so', () => {
    beforeEach(() => {
      servicesMock.mockRejectedValue(NOT_FOUND);
      changesMock.mockResolvedValue([change({ id: 'c-1' })]);
    });

    it('says the controls are off, in the one status note, where the simulated services would be', async () => {
      await renderPage();

      const note = screen.getByRole('status');
      expect(note).toHaveTextContent(OFF_NOTE);
      expect(note).toHaveTextContent(OFF_DETAIL);
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(within(screen.getByRole('region', { name: 'Simulated services' })).getByRole('status')).toBe(note);
    });

    it('shows no service cards and no mode controls', async () => {
      await renderPage();

      expect(screen.queryByRole('group')).not.toBeInTheDocument();
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
    });

    it('shows no warning at the top', async () => {
      await renderPage();

      expect(screen.queryByText('Simulated services are not working normally.')).not.toBeInTheDocument();
    });

    it('shows no recent changes and does not ask the API for them', async () => {
      await renderPage();

      expect(screen.queryByRole('heading', { name: 'Recent mode changes' })).not.toBeInTheDocument();
      expect(screen.queryByText('No mode changes yet.')).not.toBeInTheDocument();
      expect(changesMock).not.toHaveBeenCalled();
    });

    it('keeps the page header and shows no error', async () => {
      await renderPage();

      expect(screen.getByRole('heading', { level: 1, name: 'Simulated services' })).toBeVisible();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(nav.redirect).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Controls on, nothing changes', () => {
    it('asks for the changes as well as the modes and shows the cards without the off note', async () => {
      apiState({});

      await renderPage();

      expect(servicesMock).toHaveBeenCalledTimes(1);
      expect(changesMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(OFF_NOTE)).not.toBeInTheDocument();
      expect(screen.getAllByRole('group')).toHaveLength(5);
    });
  });

  describe('a problem that is not "controls off" keeps its usual handling', () => {
    it('shows the API\'s message in the section alert for a 404 that does not carry NOT_FOUND', async () => {
      servicesMock.mockRejectedValue(new ApiProblem(404, ProblemCode.InternalError, 'The API answered with something unexpected.'));
      changesMock.mockResolvedValue([]);

      await renderPage();

      expect(screen.getByRole('alert')).toHaveTextContent('The API answered with something unexpected.');
      expect(screen.queryByText(OFF_NOTE)).not.toBeInTheDocument();
    });

    it('shows the API\'s message in the section alert for a 503', async () => {
      const failure = new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.');
      servicesMock.mockRejectedValue(failure);
      changesMock.mockRejectedValue(failure);

      await renderPage();

      expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
      expect(screen.queryByText(OFF_NOTE)).not.toBeInTheDocument();
    });

    it('still sends a 401 on the modes list to /session/end', async () => {
      servicesMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'No session.'));
      changesMock.mockResolvedValue([]);

      await expect(LandingPage()).rejects.toMatchObject({ url: '/session/end?reason=ended' });
    });
  });
});

describe('simulated-service-modes: the admin console switches a mode after confirmation', () => {
  describe('Scenario: Only allowed modes are offered', () => {
    it('offers Normal, Outage and Timeout for the credit bureau, and also Timeout after commit for core banking', async () => {
      apiState({});

      await renderPage();

      expect(optionsOf(BUREAU)).toEqual(['Normal', 'Outage', 'Timeout']);
      expect(optionsOf(CORE)).toEqual(['Normal', 'Outage', 'Timeout', 'Timeout after commit']);
    });

    it('offers only what the API lists in allowedModes', async () => {
      servicesMock.mockResolvedValue({ services: servicesWith({}).map((service) => (service.service === 'kyc_aml' ? { ...service, allowedModes: ['normal', 'timeout'] } : service)) });
      changesMock.mockResolvedValue([]);

      await renderPage();

      expect(optionsOf(NAMES.kyc_aml)).toEqual(['Normal', 'Timeout']);
    });
  });

  describe('Scenario: Leo switches the bureau to outage', () => {
    beforeEach(() => {
      apiState({});
      setModeMock.mockResolvedValue(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
    });

    it('asks first, saying calls will fail at once and new applications will be referred, and sends nothing yet', async () => {
      await renderPage();

      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Calls to the simulated credit bureau will fail at once until you switch it back. New applications will be referred.');
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeVisible();
      expect(setModeMock).not.toHaveBeenCalled();
    });

    it('sends the PUT for credit_bureau and outage once he confirms, then revalidates the page', async () => {
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith('/'));
      expect(setModeMock).toHaveBeenCalledExactlyOnceWith('credit_bureau', 'outage');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('then shows "Outage" as a warning, the warning at the top, and the change first in the recent changes', async () => {
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());

      apiState({ credit_bureau: 'outage' }, [change({ id: 'c-new', changedAt: '2026-11-28T07:00:00.000Z' })]);
      await rerenderPage();

      expect(within(cardOf(BUREAU)).getByText('Outage', { selector: '[data-tone]' })).toHaveAttribute('data-tone', 'attention');
      expect(warningOf()).toHaveTextContent('The simulated credit bureau is in outage mode.');
      const first = screen.getAllByRole('listitem').find((item) => item.closest('ol') !== null);
      expect(first).toHaveTextContent(BUREAU);
      expect(first).toHaveTextContent('Leo Santiago');
    });

    it('says what a timeout does, for any service, in the fixed sentence', async () => {
      await renderPage();

      chooseMode(NAMES.kyc_aml, 'timeout');
      apply(NAMES.kyc_aml);

      expect(screen.getByRole('dialog')).toHaveTextContent('Calls to the simulated KYC/AML service will get no answer until the service timeout passes.');
    });

    it('says what an outage does for a service other than the bureau, without the line about applications', async () => {
      await renderPage();

      chooseMode(NAMES.disbursement, 'outage');
      apply(NAMES.disbursement);

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Calls to the simulated disbursement will fail at once until you switch it back.');
      expect(dialog).not.toHaveTextContent('New applications will be referred');
    });

    it('disables the button while the request is pending, so a second press sends one request', async () => {
      const pending = deferred<SimulatedServiceModeView>();
      setModeMock.mockReturnValue(pending.promise);
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' });

      fireEvent.click(confirm);

      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toBeDisabled());
      const button = within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ });
      fireEvent.click(button);
      expect(setModeMock).toHaveBeenCalledTimes(1);
      pending.resolve(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
    });

    it('keeps Apply disabled while the chosen mode is the service\'s current mode', async () => {
      await renderPage();

      expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toBeDisabled();
      chooseMode(BUREAU, 'timeout');
      expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toBeEnabled();
    });
  });

  describe('Scenario: Leo cancels the confirmation', () => {
    it('leaves core banking unchanged and sends nothing', async () => {
      apiState({});
      await renderPage();

      chooseMode(CORE, 'timeout_after_commit');
      apply(CORE);
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'The simulated core will store each booking but give no answer. A retry with the same key is safe.',
      );
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(setModeMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(within(cardOf(CORE)).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Switching back to normal needs no confirmation', () => {
    it('applies at once, with no dialog', async () => {
      apiState({ credit_bureau: 'outage' });
      setModeMock.mockResolvedValue(servicesWith({})[0] as SimulatedServiceModeView);
      await renderPage();

      chooseMode(BUREAU, 'normal');
      apply(BUREAU);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(setModeMock).toHaveBeenCalledExactlyOnceWith('credit_bureau', 'normal'));
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith('/'));
    });

    it('then shows "Normal" and the warning at the top no longer names the bureau', async () => {
      apiState({ credit_bureau: 'outage' });
      setModeMock.mockResolvedValue(servicesWith({})[0] as SimulatedServiceModeView);
      await renderPage();
      chooseMode(BUREAU, 'normal');
      apply(BUREAU);
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());

      apiState({}, [change({ id: 'c-back', fromMode: 'outage', toMode: 'normal' })]);
      await rerenderPage();

      expect(within(cardOf(BUREAU)).getByText('Normal', { selector: '[data-tone]' })).toHaveAttribute('data-tone', 'neutral');
      expect(screen.queryByText(/The simulated credit bureau is in/)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('Scenario: The session ended before the switch', () => {
    it('takes him to /session/end with the "ended" reason and changes nothing', async () => {
      setModeMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'API text that must not be used.'));

      await expect(setSimulatedServiceModeAction('credit_bureau', 'outage')).rejects.toMatchObject({ url: '/session/end?reason=ended' });

      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('uses the "expired" reason for an expired session and never puts the API text in the address', async () => {
      setModeMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, '<script>alert(1)</script>'));

      const error: unknown = await setSimulatedServiceModeAction('credit_bureau', 'outage').then(
        () => undefined,
        (reason: unknown) => reason,
      );

      expect(error).toBeInstanceOf(nav.RedirectSignal);
      expect((error as InstanceType<typeof nav.RedirectSignal>).url).toBe('/session/end?reason=expired');
    });

    it('does so when he confirms the switch on the page, and the page shows no new mode', async () => {
      apiState({});
      setModeMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'No session.'));
      // Next.js turns the redirect into a navigation; the test only records it.
      nav.redirect.mockImplementation(() => undefined as never);
      await renderPage();

      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      await waitFor(() => expect(nav.redirect).toHaveBeenCalledWith('/session/end?reason=ended'));
      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(within(cardOf(BUREAU)).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
      nav.redirect.mockImplementation((url: string) => {
        throw new nav.RedirectSignal(url);
      });
    });
  });

  describe('Scenario: The admin console says to wait', () => {
    // The sentence the API really sends (core's message), so the test sees the text the person reads.
    const TOO_MANY_MODE_CHANGES = ProblemCode.TooManyModeChanges;
    const WAIT_SENTENCE = SIMULATED_SERVICE_MODE_MESSAGES.tooManyChanges(42);

    function leoReachedTheLimit(): void {
      apiState({});
      setModeMock.mockRejectedValue(new ApiProblem(429, TOO_MANY_MODE_CHANGES, WAIT_SENTENCE, { requestId: 'req-429' }));
    }

    async function confirmSwitchToOutage(): Promise<void> {
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
    }

    it('says the change was not made, with the API\'s sentence and the request id, and the mode is unchanged', async () => {
      leoReachedTheLimit();

      await confirmSwitchToOutage();

      const bureau = cardOf(BUREAU);
      expect(await within(bureau).findByRole('alert')).toHaveTextContent(
        'The change was not made. Too many mode changes. Wait 42 seconds before trying again. (Request id: req-429)',
      );
      expect(within(bureau).getByRole('alert').textContent).not.toMatch(/not changed/i);
      expect(within(bureau).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
      expect(within(bureau).queryByText('Outage', { selector: '[data-tone]' })).not.toBeInTheDocument();
      expect(screen.queryByText(/not working normally/)).not.toBeInTheDocument();
    });

    it('shows the sentence in the card of that service only, redirects nowhere and revalidates nothing', async () => {
      leoReachedTheLimit();

      await confirmSwitchToOutage();

      await within(cardOf(BUREAU)).findByRole('alert');
      expect(within(cardOf(CORE)).queryByRole('alert')).not.toBeInTheDocument();
      expect(nav.redirect).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('keeps the status line empty and moves focus to the card heading, as for any other refusal', async () => {
      leoReachedTheLimit();

      await confirmSwitchToOutage();

      await within(cardOf(BUREAU)).findByRole('alert');
      // The refusal is set inside the transition, so the alert can appear a moment before the transition ends and
      // "Applying…" clears; wait for the settled state rather than the first frame.
      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('status')).toBeEmptyDOMElement());
      expect(document.activeElement).toBe(within(cardOf(BUREAU)).getByRole('heading', { level: 3, name: BUREAU }));
    });

    it('lets him try again after waiting: the button is usable and the next try can succeed', async () => {
      apiState({});
      setModeMock.mockRejectedValueOnce(new ApiProblem(429, TOO_MANY_MODE_CHANGES, WAIT_SENTENCE));
      setModeMock.mockResolvedValueOnce(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
      await confirmSwitchToOutage();
      await within(cardOf(BUREAU)).findByRole('alert');
      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toBeEnabled());

      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith('/'));
      expect(setModeMock).toHaveBeenCalledTimes(2);
    });

    it('returns the sentence from the Server Action without a request id when the API sent none', async () => {
      setModeMock.mockRejectedValue(new ApiProblem(429, TOO_MANY_MODE_CHANGES, WAIT_SENTENCE));

      await expect(setSimulatedServiceModeAction('credit_bureau', 'outage')).resolves.toEqual({
        problem: `The change was not made. ${WAIT_SENTENCE}`,
      });
      expect(nav.redirect).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: The API is unreachable', () => {
    const UNREACHABLE = 'The service is not reachable. Try again shortly.';

    it('says the change was not made and to try again, and shows no new mode', async () => {
      apiState({});
      setModeMock.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, UNREACHABLE));
      await renderPage();

      chooseMode(CORE, 'outage');
      apply(CORE);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      const core = cardOf(CORE);
      expect(await within(core).findByRole('alert')).toHaveTextContent(`The change was not made. ${UNREACHABLE}`);
      expect(within(core).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
      expect(within(core).queryByText('Outage', { selector: '[data-tone]' })).not.toBeInTheDocument();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('lets him try again: the button is usable once the message shows', async () => {
      apiState({});
      setModeMock.mockRejectedValueOnce(new ApiProblem(503, ProblemCode.DependencyUnavailable, UNREACHABLE));
      setModeMock.mockResolvedValueOnce(servicesWith({ core_banking: 'outage' })[3] as SimulatedServiceModeView);
      await renderPage();
      chooseMode(CORE, 'outage');
      apply(CORE);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
      await within(cardOf(CORE)).findByRole('alert');
      // The transition ends after the message shows; the button is usable again once it is back to "Apply".
      await waitFor(() => expect(within(cardOf(CORE)).getByRole('button', { name: /^Apply/ })).toBeEnabled());

      apply(CORE);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith('/'));
      expect(setModeMock).toHaveBeenCalledTimes(2);
    });

    it('lets an unexpected error that is not an API answer propagate, and revalidates nothing', async () => {
      // Behaviour change (review finding): this used to be swallowed as "The change was not made. Try again.".
      setModeMock.mockRejectedValue(new TypeError('boom'));

      await expect(setSimulatedServiceModeAction('core_banking', 'outage')).rejects.toThrow('boom');
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('shows the field message of a 422 and the request id, and revalidates nothing', async () => {
      setModeMock.mockRejectedValue(
        new ApiProblem(422, ProblemCode.ValidationFailed, 'Some fields are invalid. Correct them and try again.', {
          fieldErrors: [{ field: 'mode', message: 'mode must be one of: normal, outage, timeout' }],
          requestId: 'req-422',
        }),
      );

      const result = await setSimulatedServiceModeAction('credit_bureau', 'timeout_after_commit');

      expect(result).toEqual({ problem: 'The change was not made. mode must be one of: normal, outage, timeout (Request id: req-422)' });
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('shows the API\'s sentence for a 403', async () => {
      setModeMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Loan officer) cannot use this.'));

      await expect(setSimulatedServiceModeAction('credit_bureau', 'outage')).resolves.toEqual({
        problem: 'The change was not made. Your role (Loan officer) cannot use this.',
      });
    });

    it('does not call the API for a service or mode name the console does not know', async () => {
      await expect(setSimulatedServiceModeAction('payments', 'outage')).resolves.toEqual({ problem: 'The change was not made. Try again.' });
      await expect(setSimulatedServiceModeAction('credit_bureau', 'melting')).resolves.toEqual({ problem: 'The change was not made. Try again.' });

      expect(setModeMock).not.toHaveBeenCalled();
    });

    it('does not call the API for input that is not a pair of strings (the action is a public endpoint)', async () => {
      await expect(setSimulatedServiceModeAction(undefined, 'outage')).resolves.toEqual({ problem: 'The change was not made. Try again.' });
      await expect(setSimulatedServiceModeAction({ service: 'credit_bureau' }, ['outage'])).resolves.toEqual({
        problem: 'The change was not made. Try again.',
      });

      expect(setModeMock).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the structure that keeps a
    // 360 px screen from scrolling sideways: one column that becomes two from `md`, no fixed widths, text that wraps.
    beforeEach(() => apiState({ credit_bureau: 'outage' }, [change({ id: 'c-1' })]));

    it('has every service, its mode, its control and the recent changes in the markup', async () => {
      await renderPage();

      expect(screen.getAllByRole('group')).toHaveLength(5);
      expect(screen.getAllByRole('combobox')).toHaveLength(5);
      expect(screen.getAllByRole('button', { name: /^Apply/ })).toHaveLength(5);
      expect(screen.getAllByText(/^Starts as:/)).toHaveLength(5);
      expect(screen.getByRole('heading', { name: 'Recent mode changes' })).toBeVisible();
      expect(screen.getAllByRole('listitem').filter((item) => item.closest('ol') !== null)).toHaveLength(1);
    });

    it('lays the cards out in one column on a phone and two from md', async () => {
      await renderPage();

      const grid = cardOf(BUREAU).parentElement;
      expect(grid).toHaveClass('grid', 'grid-cols-1', 'md:grid-cols-2');
    });

    it('lets the cards and the apply button fill the width on a phone', async () => {
      await renderPage();

      expect(cardOf(BUREAU)).toHaveClass('min-w-0');
      expect(within(cardOf(BUREAU)).getByRole('combobox')).toHaveClass('w-full');
      expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toHaveClass('w-full');
    });

    it('uses no fixed pixel widths and no horizontal scroll container', async () => {
      const { container } = await renderPage();

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w|max-w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets the confirmation shrink to the screen and stack its buttons on a phone', async () => {
      await renderPage();
      chooseMode(NAMES.kyc_aml, 'outage');
      apply(NAMES.kyc_aml);

      const dialog = screen.getByRole('dialog');

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });

    it('keeps the same content for a 1280 px screen: no part is hidden by a breakpoint', async () => {
      const { container } = await renderPage();

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(hidden|sm:hidden|md:hidden|lg:hidden)(\s|$)/);
      }
    });
  });
});

// Adversarial pass (task 6.10): every service and every mode rather than the one pair each Scenario names.
const NON_NORMAL_CHOICES = ORDER.flatMap((service) =>
  allowedModesOf(service)
    .filter((mode) => mode !== 'normal')
    .map((mode) => [NAMES[service], service, mode] as const),
);

describe('simulated-service-modes: the admin console, for every service and mode', () => {
  it.each(NON_NORMAL_CHOICES)('%s: choosing %s/%s asks for confirmation first and sends nothing until he confirms', async (name, service, mode) => {
    apiState({});
    setModeMock.mockResolvedValue(servicesWith({ [service]: mode })[ORDER.indexOf(service)] as SimulatedServiceModeView);
    await renderPage();

    chooseMode(name, mode);
    apply(name);

    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveTextContent(/\S/);
    expect(setModeMock).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
    await waitFor(() => expect(setModeMock).toHaveBeenCalledExactlyOnceWith(service, mode));
  });

  it.each(ORDER.map((service) => [NAMES[service], service] as const))('%s: switching it back to Normal needs no confirmation', async (name, service) => {
    apiState({ [service]: 'outage' });
    setModeMock.mockResolvedValue(servicesWith({})[ORDER.indexOf(service)] as SimulatedServiceModeView);
    await renderPage();

    chooseMode(name, 'normal');
    apply(name);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(setModeMock).toHaveBeenCalledExactlyOnceWith(service, 'normal'));
  });

  it('switching core banking from timeout after commit back to Normal needs no confirmation', async () => {
    apiState({ core_banking: 'timeout_after_commit' });
    setModeMock.mockResolvedValue(servicesWith({})[3] as SimulatedServiceModeView);
    await renderPage();

    chooseMode(CORE, 'normal');
    apply(CORE);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(setModeMock).toHaveBeenCalledExactlyOnceWith('core_banking', 'normal'));
  });

  it.each([
    ['timeout', 'Timeout'],
    ['timeout_after_commit', 'Timeout after commit'],
    ['outage', 'Outage'],
  ] as const)('a service in %s shows "%s" as a warning pill, not a neutral one', async (mode, label) => {
    apiState({ core_banking: mode });

    await renderPage();

    const pill = within(cardOf(CORE)).getByText(label, { selector: '[data-tone]' });
    expect(pill).toHaveAttribute('data-tone', 'attention');
    // The attention tone is the warning-soft pair since AIM-28 (console-ux), matching "shown as a warning".
    expect(pill.className).toContain('bg-warning-soft');
  });

  it('warns at the top, naming each of the five services when all five are not Normal', async () => {
    apiState({ credit_bureau: 'outage', kyc_aml: 'timeout', e_signature: 'outage', core_banking: 'timeout_after_commit', disbursement: 'timeout' });

    await renderPage();

    const warning = warningOf();
    expect(within(warning).getAllByRole('listitem')).toHaveLength(5);
    expect(warning).toHaveTextContent('The simulated credit bureau is in outage mode.');
    expect(warning).toHaveTextContent('The simulated KYC/AML service is in timeout mode.');
    expect(warning).toHaveTextContent('The simulated e-signature is in outage mode.');
    expect(warning).toHaveTextContent('The simulated core banking is in timeout-after-commit mode.');
    expect(warning).toHaveTextContent('The simulated disbursement is in timeout mode.');
  });

  it('the warning names only the services that are not Normal: a bureau back to Normal is not named beside core banking', async () => {
    apiState({ core_banking: 'timeout' });

    await renderPage();

    const warning = warningOf();
    expect(warning).toHaveTextContent('The simulated core banking is in timeout mode.');
    expect(warning).not.toHaveTextContent('credit bureau');
  });

  it('shows a start-up mode that differs from the default, beside a current mode that differs from it', async () => {
    servicesMock.mockResolvedValue({
      services: servicesWith({ core_banking: 'outage' }).map((service) => (service.service === 'core_banking' ? { ...service, startUpMode: 'timeout' as const } : service)),
    });
    changesMock.mockResolvedValue([]);

    await renderPage();

    expect(cardOf(CORE)).toHaveTextContent('Starts as: Timeout');
    expect(within(cardOf(CORE)).getByText('Outage', { selector: '[data-tone]' })).toBeVisible();
    expect(cardOf(BUREAU)).toHaveTextContent('Starts as: Normal');
  });

  it('names the service and the mode in the confirmation title', async () => {
    apiState({});
    await renderPage();

    chooseMode(BUREAU, 'timeout');
    apply(BUREAU);

    expect(screen.getByRole('dialog')).toHaveAccessibleName('Switch the simulated credit bureau to timeout?');
  });

  it('after a cancel, applying the same mode again asks again', async () => {
    apiState({});
    await renderPage();
    chooseMode(CORE, 'outage');
    apply(CORE);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    apply(CORE);

    expect(screen.getByRole('dialog')).toBeVisible();
    expect(setModeMock).not.toHaveBeenCalled();
  });

  it('a cancel on one service sends nothing and leaves every service in Normal', async () => {
    apiState({});
    await renderPage();
    chooseMode(NAMES.disbursement, 'timeout');
    apply(NAMES.disbursement);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(setModeMock).not.toHaveBeenCalled();
    for (const service of ORDER) {
      expect(within(cardOf(NAMES[service])).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
    }
  });

  it('a refused switch (403) shows the API sentence in the card of that service only and keeps its old mode', async () => {
    apiState({});
    setModeMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Loan officer) cannot use this.'));
    await renderPage();
    chooseMode(BUREAU, 'outage');
    apply(BUREAU);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

    expect(await within(cardOf(BUREAU)).findByRole('alert')).toHaveTextContent('The change was not made. Your role (Loan officer) cannot use this.');
    expect(within(cardOf(CORE)).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(cardOf(BUREAU)).getByText('Normal', { selector: '[data-tone]' })).toBeVisible();
  });

  it('an error that is not an API answer goes to the error boundary, with no raw error text, rather than a card message', async () => {
    // Behaviour change (review finding): this used to show "Try again." in the card; the action now rethrows.
    apiState({});
    setModeMock.mockRejectedValue(new TypeError('fetch failed'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<PageBoundary>{await LandingPage()}</PageBoundary>);
    chooseMode(CORE, 'outage');
    apply(CORE);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

    expect(await screen.findByText('The page failed to load.')).toBeVisible();
    expect(screen.queryByText(/fetch failed/)).not.toBeInTheDocument();
  });

  it('an ended session found while loading the recent changes alone also sends him to sign in', async () => {
    servicesMock.mockResolvedValue({ services: servicesWith({}) });
    changesMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'No session.'));

    await expect(LandingPage()).rejects.toMatchObject({ url: '/session/end?reason=ended' });
  });

  it('an ended session at the landing data itself sends him to sign in before any service is read', async () => {
    homeMock.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session expired.'));

    await expect(LandingPage()).rejects.toMatchObject({ url: '/session/end?reason=expired' });
    expect(servicesMock).not.toHaveBeenCalled();
  });

  it('fifty changes stay one list with one entry per change, in the order the API sent them', async () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      change({ id: `c-${index}`, changedAt: new Date(Date.UTC(2026, 10, 28, 6, 0, 0) - index * 60_000).toISOString() }),
    );
    apiState({ credit_bureau: 'outage' }, many);

    await renderPage();

    const items = screen.getAllByRole('listitem').filter((item) => item.closest('ol') !== null);
    expect(items).toHaveLength(50);
    expect(items[0]?.querySelector('time')).toHaveAttribute('datetime', many[0]?.changedAt);
    expect(items[49]?.querySelector('time')).toHaveAttribute('datetime', many[49]?.changedAt);
  });

  it('a change by an administrator shows the person and the role, and one by the API start-up shows no person', async () => {
    apiState({}, [change({ id: 'c-a' }), change({ id: 'c-b', source: 'start_up', changedBy: null, fromMode: 'outage', toMode: 'normal' })]);

    await renderPage();

    const [admin, startUp] = screen.getAllByRole('listitem').filter((item) => item.closest('ol') !== null);
    expect(admin).toHaveTextContent('Leo Santiago');
    expect(admin).toHaveTextContent('Tenant administrator');
    expect(admin).not.toHaveTextContent('API start-up');
    expect(startUp).toHaveTextContent('API start-up');
    expect(startUp).not.toHaveTextContent('Tenant administrator');
  });
});

describe('simulated-service-modes: where the warning and the section sit, and how they sound (review findings)', () => {
  it('puts the warning first in the main landmark, before the page heading', async () => {
    apiState({ credit_bureau: 'outage' });

    await renderPage();

    const main = screen.getByRole('main');
    const warning = warningOf();
    expect(main).toContainElement(warning);
    expect(main.firstElementChild).toBe(warning);
    expect(warning.compareDocumentPosition(within(main).getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts the Simulated services section inside the main landmark, after the built-in content', async () => {
    apiState({});

    await renderPage();

    const main = screen.getByRole('main');
    const section = within(main).getByRole('region', { name: 'Simulated services' });
    expect(main.lastElementChild).toBe(section);
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('nests the headings: h1, then the section at h2, then each card and "Recent mode changes" at h3', async () => {
    apiState({});

    await renderPage();

    const section = screen.getByRole('region', { name: 'Simulated services' });
    expect(within(section).getByRole('heading', { level: 2, name: 'Simulated services' })).toBeVisible();
    const cardTitles = within(section)
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent);
    expect(cardTitles).toEqual([...ORDER.map((service) => NAMES[service]), 'Recent mode changes']);
    expect(within(section).getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('labels the recent changes list by its heading: a region named "Recent mode changes" holds the list', async () => {
    apiState({}, [change({ id: 'c-1' })]);

    await renderPage();

    const region = screen.getByRole('region', { name: 'Recent mode changes' });
    expect(within(region).getByRole('heading', { level: 3, name: 'Recent mode changes' })).toBeVisible();
    expect(within(region).getAllByRole('listitem')).toHaveLength(1);
  });

  it('words the warning with a next step: switch the service back to Normal', async () => {
    apiState({ credit_bureau: 'outage' });

    await renderPage();

    expect(warningOf()).toHaveTextContent('The simulated credit bureau is in outage mode. Switch it back to Normal below.');
  });

  it('announces the warning politely (role "status"), not as an error alert', async () => {
    apiState({ credit_bureau: 'outage' });

    await renderPage();

    expect(warningOf()).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('gives a mode that is not Normal an icon beside its words, as the neutral mode has', async () => {
    apiState({ credit_bureau: 'outage' });

    await renderPage();

    expect(within(cardOf(BUREAU)).getByText('Outage', { selector: '[data-tone]' }).querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(within(cardOf(CORE)).getByText('Normal', { selector: '[data-tone]' }).querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  describe('the status line and the focus on a card', () => {
    it('says "Applying…" in a status line while the request is pending, and moves focus to the card heading', async () => {
      const pending = deferred<SimulatedServiceModeView>();
      setModeMock.mockReturnValue(pending.promise);
      apiState({});
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      const status = await waitFor(() => {
        const line = within(cardOf(BUREAU)).getAllByRole('status').find((element) => element.tagName === 'P');
        expect(line).toHaveTextContent('Applying…');
        return line;
      });
      expect(status).toBeVisible();
      expect(document.activeElement).toBe(within(cardOf(BUREAU)).getByRole('heading', { level: 3, name: BUREAU }));
      pending.resolve(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
    });

    it('says what the service is now after a success, and leaves focus on the card heading', async () => {
      apiState({});
      setModeMock.mockResolvedValue(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
      const { rerender } = await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      // The action revalidates the page, so the card gets the new live mode, as the server sends it.
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith('/'));
      apiState({ credit_bureau: 'outage' });
      await act(async () => {
        rerender(await LandingPage());
      });

      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('status')).toHaveTextContent('The simulated credit bureau is now in outage mode.'));
      expect(document.activeElement).toBe(within(cardOf(BUREAU)).getByRole('heading', { level: 3, name: BUREAU }));
    });

    it('says the problem sentence in the card alert after a refusal, with no "is now" line, and focus on the heading', async () => {
      apiState({});
      setModeMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Loan officer) cannot use this.'));
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      expect(await within(cardOf(BUREAU)).findByRole('alert')).toHaveTextContent('The change was not made. Your role (Loan officer) cannot use this.');
      // The refusal is set inside the transition, so the alert can appear a moment before "Applying…" clears.
      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('status')).toBeEmptyDOMElement());
      expect(document.activeElement).toBe(within(cardOf(BUREAU)).getByRole('heading', { level: 3, name: BUREAU }));
    });
  });

  describe('the status line and the button name (review findings)', () => {
    it('keeps the status line in the accessibility tree and not hidden while it is empty, so its first text is announced', async () => {
      apiState({});
      await renderPage();

      const status = within(cardOf(BUREAU)).getByRole('status');
      expect(status).toBeEmptyDOMElement();
      expect(status).toBeVisible();
      expect(status.className).not.toMatch(/(^|\s)(hidden|empty:hidden)(\s|$)/);
      expect(status.parentElement?.className ?? '').not.toMatch(/(^|\s)hidden(\s|$)/);
    });

    it('does not change the button name to "Applying…" while pending: the name stays "Apply …" and the status line says "Applying…"', async () => {
      const pending = deferred<SimulatedServiceModeView>();
      setModeMock.mockReturnValue(pending.promise);
      apiState({});
      await renderPage();
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));

      await waitFor(() => expect(within(cardOf(BUREAU)).getByRole('status')).toHaveTextContent('Applying…'));
      const button = within(cardOf(BUREAU)).getByRole('button', { name: 'Apply to the simulated credit bureau' });
      expect(button).toBeDisabled();
      expect(button).not.toHaveTextContent('Applying');
      pending.resolve(servicesWith({ credit_bureau: 'outage' })[0] as SimulatedServiceModeView);
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
    });
  });

  describe('a choice that is stale once the live mode changes', () => {
    function bureauIn(mode: SimulatedServiceModeName): SimulatedServiceModeView {
      return servicesWith({ credit_bureau: mode })[0] as SimulatedServiceModeView;
    }

    it('resets the select to the new live mode when the mode changes under an open choice', () => {
      const { rerender } = render(<SimulatedServiceCard service={bureauIn('normal')} />);
      chooseMode(BUREAU, 'timeout');
      expect(within(cardOf(BUREAU)).getByRole('combobox')).toHaveValue('timeout');

      rerender(<SimulatedServiceCard service={bureauIn('outage')} />);

      expect(within(cardOf(BUREAU)).getByRole('combobox')).toHaveValue('outage');
      expect(within(cardOf(BUREAU)).getByRole('button', { name: /^Apply/ })).toBeDisabled();
    });

    it('clears a stale "is now" line when the live mode changes from elsewhere, so it never contradicts the pill', async () => {
      apiState({});
      setModeMock.mockResolvedValue(bureauIn('outage'));
      const { rerender } = render(<SimulatedServiceCard service={bureauIn('normal')} />);
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
      // The card is rendered on its own, so the transition is let finish inside act rather than polled for.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      // The action revalidates the page, so the card gets the live mode it just set.
      rerender(<SimulatedServiceCard service={bureauIn('outage')} />);
      expect(within(cardOf(BUREAU)).getByRole('status')).toHaveTextContent('The simulated credit bureau is now in outage mode.');

      rerender(<SimulatedServiceCard service={bureauIn('timeout')} />);

      expect(within(cardOf(BUREAU)).getByRole('status')).toBeEmptyDOMElement();
      expect(within(cardOf(BUREAU)).getByText('Timeout', { selector: '[data-tone]' })).toBeVisible();
    });

    it('keeps the "is now" line when the refresh brings the mode the action set', async () => {
      apiState({});
      setModeMock.mockResolvedValue(bureauIn('outage'));
      const { rerender } = render(<SimulatedServiceCard service={bureauIn('normal')} />);
      chooseMode(BUREAU, 'outage');
      apply(BUREAU);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm switch' }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      rerender(<SimulatedServiceCard service={bureauIn('outage')} />);

      expect(within(cardOf(BUREAU)).getByRole('status')).toHaveTextContent('The simulated credit bureau is now in outage mode.');
      expect(within(cardOf(BUREAU)).getByRole('combobox')).toHaveValue('outage');
    });

    it('keeps the choice while the live mode stays the same', () => {
      const { rerender } = render(<SimulatedServiceCard service={bureauIn('normal')} />);
      chooseMode(BUREAU, 'timeout');

      rerender(<SimulatedServiceCard service={bureauIn('normal')} />);

      expect(within(cardOf(BUREAU)).getByRole('combobox')).toHaveValue('timeout');
    });
  });
});
