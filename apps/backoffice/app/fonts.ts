import localFont from 'next/font/local';

/**
 * Self-hosted variable fonts (SIL OFL 1.1), kept in packages/ui/src/fonts. Next bundles the files
 * with the app at build time, so nothing is fetched from a third-party host. Each font exposes a
 * CSS variable that packages/ui/src/styles.css reads for --font-sans, --font-display and --font-mono.
 */
export const manrope = localFont({
  src: '../../../packages/ui/src/fonts/manrope/Manrope[wght].ttf',
  variable: '--font-manrope',
  weight: '200 800',
  display: 'swap',
});

export const bricolage = localFont({
  src: '../../../packages/ui/src/fonts/bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf',
  variable: '--font-bricolage',
  weight: '200 800',
  display: 'swap',
});

export const jetbrainsMono = localFont({
  src: '../../../packages/ui/src/fonts/jetbrainsmono/JetBrainsMono[wght].ttf',
  variable: '--font-jetbrains',
  weight: '100 800',
  display: 'swap',
});
