import type { SimulatedServiceModesView } from '@whitebank-lending-mvp/core/api';
import { Alert } from '@whitebank-lending-mvp/ui';
import { nonNormalWarning } from './simulated-service-text';
import { isProblem, type SectionProblem } from './simulated-services-section';

/**
 * The warning at the top of the page while any simulated service is not in normal mode. It states a condition, not a
 * failed request, so it is an attention notice announced politely (role "status"), not an error alert. Nothing shows
 * when every service is normal or when the services could not be loaded (the section says that).
 */
export function NonNormalWarning({ modes }: { readonly modes: SimulatedServiceModesView | SectionProblem }) {
  if (isProblem(modes)) {
    return null;
  }
  const notNormal = modes.services.filter((service) => service.mode !== 'normal');
  if (notNormal.length === 0) {
    return null;
  }
  return (
    <Alert
      variant="warning"
      className="flex items-start gap-3 border bg-warning-soft px-4 py-3.5 before:mt-px before:inline-flex before:size-6 before:flex-none before:items-center before:justify-center before:rounded-full before:bg-warning before:text-sm before:font-extrabold before:text-warning-foreground before:[content:'!'_/_'']"
    >
      <div className="min-w-0">
        <p className="font-bold">Simulated services are not working normally.</p>
        <ul role="list" className="mt-1 flex flex-col gap-1">
          {notNormal.map((service) => (
            <li key={service.service}>{nonNormalWarning(service.service, service.mode)}</li>
          ))}
        </ul>
      </div>
    </Alert>
  );
}
