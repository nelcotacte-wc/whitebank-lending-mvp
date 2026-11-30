'use client';

import type { SimulatedServiceModeName, SimulatedServiceModeView } from '@whitebank-lending-mvp/core/api';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, Label, Select, SimulatedBadge } from '@whitebank-lending-mvp/ui';
import { useEffect, useId, useState, useTransition } from 'react';
import { setSimulatedServiceModeAction } from './actions';
import { ModePill } from './mode-pill';
import { confirmationText, MODE_LABELS, modeAppliedText, servicePhrase } from './simulated-service-text';

export interface SimulatedServiceCardProps {
  readonly service: SimulatedServiceModeView;
}

/**
 * One simulated service: its label, its mode in words, the mode it starts with and a choice of the modes it allows.
 * A non-normal mode asks for confirmation first, saying what calls will do; `normal` applies at once. The button is
 * disabled while the request is pending, so a double press sends one request. A status line says "Applying…" and then
 * what the service is now, and focus rests on the card's heading while the request is pending and when it ends (the
 * button that was pressed is disabled meanwhile, and a disabled control cannot keep focus). The card is not remounted
 * when the mode changes, so that line and the focus survive the page's refresh; the choice resets to the live mode instead.
 */
export function SimulatedServiceCard({ service }: SimulatedServiceCardProps) {
  const [selected, setSelected] = useState<SimulatedServiceModeName>(service.mode);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The line is kept with the mode it announces: it shows only while that mode is the live one, so a refresh that brings
  // the new mode keeps it and a change from elsewhere to another mode hides it.
  const [applied, setApplied] = useState<{ readonly mode: SimulatedServiceModeName; readonly text: string } | null>(null);
  const [shownMode, setShownMode] = useState(service.mode);
  const [pending, startTransition] = useTransition();
  const selectId = useId();
  const titleId = useId();
  const confirmation = confirmationText(service.service, selected);

  // A new live mode (this change, or another administrator's) drops a stale choice: the select and the pill show the
  // mode in force. The "is now" line needs no reset: it is rendered only while its mode is the live one.
  if (shownMode !== service.mode) {
    setShownMode(service.mode);
    setSelected(service.mode);
  }
  const appliedText = applied !== null && applied.mode === service.mode ? applied.text : null;

  useEffect(() => {
    if (pending) {
      document.getElementById(titleId)?.focus();
    }
  }, [pending, titleId]);

  function send(): void {
    setConfirming(false);
    setProblem(null);
    setApplied(null);
    const mode = selected;
    startTransition(async () => {
      // A 401 redirects inside the action. A failure the API answered, or a network failure the API client turned
      // into a 503 ApiProblem, comes back as `problem` and is shown in this card. An error that is not an
      // ApiProblem (a bug) is thrown by the action and goes to the page's error boundary.
      const result = await setSimulatedServiceModeAction(service.service, mode);
      setProblem(result.problem);
      setApplied(result.problem === null ? { mode, text: modeAppliedText(service.service, mode) } : null);
      document.getElementById(titleId)?.focus();
    });
  }

  function apply(): void {
    if (pending) {
      return;
    }
    if (confirmation === null) {
      send();
    } else {
      setConfirming(true);
    }
  }

  return (
    <Card className="min-w-0 p-5" aria-labelledby={titleId} role="group">
      <CardHeader className="p-0 sm:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SimulatedBadge />
          <ModePill mode={service.mode} />
        </div>
        <CardTitle as="h3" id={titleId} tabIndex={-1} className="break-words text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          {service.name}
        </CardTitle>
        <p className="text-[13.5px] text-muted-foreground">Starts as: {MODE_LABELS[service.startUpMode]}</p>
      </CardHeader>
      <CardContent className="mt-4 flex flex-col gap-3 border-t border-secondary p-0 pt-4 sm:p-0 sm:pt-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor={selectId}>Mode for the {servicePhrase(service.service)}</Label>
          <Select
            id={selectId}
            value={selected}
            disabled={pending}
            onChange={(event) => {
              setSelected(event.target.value as SimulatedServiceModeName);
              setProblem(null);
              setApplied(null);
            }}
          >
            {service.allowedModes.map((mode) => (
              <option key={mode} value={mode}>
                {MODE_LABELS[mode]}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col">
          {/* The button keeps its name while it is disabled; the status line says what is happening. */}
          <Button type="button" disabled={pending || selected === service.mode} className="w-full sm:w-auto" onClick={apply}>
            Apply <span className="sr-only">to the {servicePhrase(service.service)}</span>
          </Button>
          {/* Always in the page and in the accessibility tree, so the first change of its text is announced; empty, it takes no room. */}
          <p
            role="status"
            className={
              appliedText && !pending
                ? "mt-2 flex items-center gap-2 text-[13.5px] font-semibold text-foreground before:inline-flex before:size-5 before:flex-none before:items-center before:justify-center before:rounded-full before:bg-success before:text-xs before:font-extrabold before:text-success-foreground before:[content:'✓'_/_'']"
                : 'mt-2 text-[13.5px] font-semibold text-foreground empty:mt-0'
            }
          >
            {pending ? 'Applying…' : appliedText ? appliedText : null}
          </p>
        </div>
        {problem ? (
          <Alert
            variant="destructive"
            className="flex items-start gap-2 border-0 bg-transparent p-0 font-semibold before:mt-px before:inline-flex before:size-5 before:flex-none before:items-center before:justify-center before:rounded-full before:bg-destructive before:text-xs before:font-extrabold before:text-destructive-foreground before:[content:'!'_/_'']"
          >
            <span className="min-w-0">{problem}</span>
          </Alert>
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        title={`Switch the ${servicePhrase(service.service)} to ${MODE_LABELS[selected].toLowerCase()}?`}
        confirmLabel="Confirm switch"
        onConfirm={send}
        onCancel={() => setConfirming(false)}
      >
        <p>{confirmation}</p>
      </ConfirmDialog>
    </Card>
  );
}
