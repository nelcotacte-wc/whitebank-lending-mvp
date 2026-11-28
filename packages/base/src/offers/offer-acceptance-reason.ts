/**
 * The history entry's reason for AUTO_APPROVED or APPROVED to OFFER_ACCEPTED, in staff words (design
 * D1), naming the simulated e-signature: "Offer accepted by the borrower, recorded by Paolo Tan.
 * Simulated e-signature SIM-ES-0A1B2C3D4E5F."
 */
export function offerAcceptanceReason(recorderName: string, signatureReference: string): string {
  return `Offer accepted by the borrower, recorded by ${recorderName}. Simulated e-signature ${signatureReference}.`;
}
