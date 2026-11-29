// The six seeded staff users (seed-data spec). No password: sign-in.ts reads it.

export type ConsoleName = 'staff' | 'admin';

export interface SeededUser {
  /** Short key, used for the saved-session file name. */
  readonly key: string;
  readonly name: string;
  readonly email: string;
  /** The role as the landing page words it. */
  readonly role: string;
  readonly console: ConsoleName;
}

export const paolo: SeededUser = {
  key: 'paolo-tan',
  name: 'Paolo Tan',
  email: 'paolo.tan@whitebank.test',
  role: 'Loan officer',
  console: 'staff',
};
export const rina: SeededUser = {
  key: 'rina-aquino',
  name: 'Rina Aquino',
  email: 'rina.aquino@whitebank.test',
  role: 'Approver',
  console: 'staff',
};
export const ben: SeededUser = {
  key: 'ben-castro',
  name: 'Ben Castro',
  email: 'ben.castro@whitebank.test',
  role: 'Approver',
  console: 'staff',
};
export const marco: SeededUser = {
  key: 'marco-bautista',
  name: 'Marco Bautista',
  email: 'marco.bautista@whitebank.test',
  role: 'Loan operations',
  console: 'staff',
};
export const ella: SeededUser = {
  key: 'ella-reyes',
  name: 'Ella Reyes',
  email: 'ella.reyes@whitebank.test',
  role: 'Loan operations supervisor',
  console: 'staff',
};
export const leo: SeededUser = {
  key: 'leo-santiago',
  name: 'Leo Santiago',
  email: 'leo.santiago@whitebank.test',
  role: 'Tenant administrator',
  console: 'admin',
};

/** The users `setup-auth` signs in and saves a session for: all six seeded users (design D5). */
export const SAVED_SESSION_USERS = [paolo, rina, ben, marco, ella, leo] as const;
