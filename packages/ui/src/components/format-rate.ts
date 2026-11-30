/**
 * A rate in percent as people read it: "1.6000" is "1.6%", "2.0000" is "2%". Text only, so no digit is rounded and
 * no arithmetic is done on the decimal string. Offers, confirmations and the case page all word a rate this way.
 */
export function formatRatePercent(percent: string): string {
  const trimmed = percent.includes('.') ? percent.replace(/0+$/, '').replace(/\.$/, '') : percent;
  return `${trimmed}%`;
}
