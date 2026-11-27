/**
 * Fixed ids for every seeded row (design D8). They never change, so tests, docs
 * and later items can refer to them, and re-running the seed is a no-op.
 */
export const SEED_IDS = {
  tenant: 'a1000000-0000-4000-8000-000000000001',
  staff: {
    paoloTan: 'a1000000-0000-4000-8000-000000000101',
    rinaAquino: 'a1000000-0000-4000-8000-000000000102',
    benCastro: 'a1000000-0000-4000-8000-000000000103',
    marcoBautista: 'a1000000-0000-4000-8000-000000000104',
    ellaReyes: 'a1000000-0000-4000-8000-000000000105',
    leoSantiago: 'a1000000-0000-4000-8000-000000000106',
  },
  approvalAuthorities: {
    rinaAquino: 'a1000000-0000-4000-8000-000000000201',
    benCastro: 'a1000000-0000-4000-8000-000000000202',
  },
  applicants: {
    mariaSantos: 'a1000000-0000-4000-8000-000000000301',
    joelReyes: 'a1000000-0000-4000-8000-000000000302',
    ramonCruz: 'a1000000-0000-4000-8000-000000000303',
    lizaNavarro: 'a1000000-0000-4000-8000-000000000304',
    nicoVillareal: 'a1000000-0000-4000-8000-000000000305',
    rafaelGomez: 'a1000000-0000-4000-8000-000000000306',
  },
  personalLoanV1: 'a1000000-0000-4000-8000-000000000401',
  ruleSetV1: 'a1000000-0000-4000-8000-000000000501',
  scorecardV1: 'a1000000-0000-4000-8000-000000000601',
} as const;
