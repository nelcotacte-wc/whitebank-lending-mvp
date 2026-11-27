export const EmploymentType = { Employed: 'employed', SelfEmployed: 'self_employed' } as const;
export type EmploymentType = (typeof EmploymentType)[keyof typeof EmploymentType];
