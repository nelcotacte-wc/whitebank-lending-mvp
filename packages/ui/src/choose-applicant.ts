import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** The Applicant field is a styled list (loan-applications "The applicant is chosen from a styled list"): open it, pick by name. */
export async function chooseApplicant(user: ReturnType<typeof userEvent.setup>, optionName: string): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: 'Applicant' }));
  await user.click(await screen.findByRole('option', { name: optionName }));
}
