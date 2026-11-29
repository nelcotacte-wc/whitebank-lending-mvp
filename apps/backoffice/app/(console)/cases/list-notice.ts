/** The notice shown on the case list after a return, by the allow-listed `?notice=` value. Anything else shows nothing. */
export const LIST_NOTICES: Readonly<Record<string, string>> = {
  returned: 'Case returned to the loan officer.',
};

/** The list notice for a `notice` query value, or null for a missing, repeated or unknown value. Never echoes the value. */
export function listNoticeFor(value: string | readonly string[] | undefined): string | null {
  if (typeof value !== 'string' || !Object.hasOwn(LIST_NOTICES, value)) {
    return null;
  }
  return LIST_NOTICES[value] ?? null;
}
