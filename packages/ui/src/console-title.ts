import { CONSOLE_LABELS, type Console } from '@whitebank-lending-mvp/core/api';

/** "Staff console" or "Admin console", from the shared lower-case label. */
export function consoleTitle(console: Console): string {
  const label = CONSOLE_LABELS[console];
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}
