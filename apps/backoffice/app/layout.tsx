import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { bricolage, jetbrainsMono, manrope } from './fonts';

export const metadata: Metadata = {
  title: 'WhiteBank staff console',
  description: 'WhiteBank Lending MVP staff console.',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${bricolage.variable} ${jetbrainsMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
