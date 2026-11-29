/** The look every link that stands on its own shares: a 44 px tap height, an underline and the focus ring (design D2). */
export const LINK_CLASS =
  'inline-flex min-h-touch min-w-0 items-center break-words font-medium text-primary underline underline-offset-4 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/**
 * A link inside a sentence (for example the console address in a sign-in refusal). It flows and wraps with the text
 * around it, so a long address never pushes past the card at phone width; the sentence's line height stays normal.
 */
export const INLINE_LINK_CLASS =
  'break-all font-medium text-primary underline underline-offset-4 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
