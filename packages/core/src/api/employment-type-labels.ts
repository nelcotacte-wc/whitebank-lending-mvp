/** How staff see each employment type the API carries, defined once for the consoles. */
export const EMPLOYMENT_TYPE_LABELS = {
  employed: 'Employed',
  self_employed: 'Self-employed',
} as const satisfies Readonly<Record<'employed' | 'self_employed', string>>;
