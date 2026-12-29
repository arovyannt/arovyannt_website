import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { brandMetadata } from '@arovyannt/ui';
import './globals.css';

// Admin application uses Manrope exclusively (Master Handoff v1.2).
// Genuine supplied Google Fonts variable TTF (SIL OFL 1.1) — zero external font requests.
const manrope = localFont({
  src: '../../../../packages/ui/fonts/manrope/Manrope-VariableFont_wght.ttf',
  weight: '200 800',
  style: 'normal',
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: `${brandMetadata.name} Admin Console`,
  description: 'Protected AROVYANNT administration, governance, and security console.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={manrope.variable}>
      <body className="min-h-dvh bg-alabaster font-sans text-pine antialiased">{children}</body>
    </html>
  );
}
