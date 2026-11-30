import { NotFoundView } from '@whitebank-lending-mvp/ui';
import { ConsoleFrame } from './console-frame';

/**
 * Root not-found boundary. It sits outside `(console)/layout.tsx`, so it draws the shell through the same frame, which
 * reads the session itself. Signed-out browsers never get here: `proxy.ts` sends them to sign-in first.
 */
export default function NotFound() {
  return (
    <ConsoleFrame>
      <NotFoundView actionLabel="Back to cases" actionHref="/cases" />
    </ConsoleFrame>
  );
}
