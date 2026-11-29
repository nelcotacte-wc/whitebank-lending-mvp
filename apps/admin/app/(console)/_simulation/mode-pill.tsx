import type { SimulatedServiceModeName } from '@whitebank-lending-mvp/core/api';
import { TonePill } from '@whitebank-lending-mvp/ui';
import { MODE_LABELS } from './simulated-service-text';

/**
 * A simulated service's mode in words: neutral for Normal, the attention tone StatusPill uses for any other mode.
 * Both carry an icon; the words carry the meaning and colour only adds to it.
 */
export function ModePill({ mode, className }: { readonly mode: SimulatedServiceModeName; readonly className?: string }) {
  const notNormal = mode !== 'normal';
  return (
    <TonePill tone={notNormal ? 'attention' : 'neutral'} className={className}>
      {MODE_LABELS[mode]}
    </TonePill>
  );
}
