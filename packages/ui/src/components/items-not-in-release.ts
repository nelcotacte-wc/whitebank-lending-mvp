/** The standing limitations of the prototype, shown as plain text (design D4). */
export const ITEMS_NOT_IN_RELEASE: readonly string[] = [
  'Customer site',
  'Real credit bureau and KYC/AML',
  'Real core banking and payouts',
];

/** The admin console lists its own two edit items after the shared three (design D4). */
export const ADMIN_ITEMS_NOT_IN_RELEASE: readonly string[] = [
  ...ITEMS_NOT_IN_RELEASE,
  'Editing users',
  'Editing credit policy',
];
