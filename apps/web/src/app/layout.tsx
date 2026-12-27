import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { brandMetadata } from '@arovyannt/ui';
import './globals.css';

// Genuine supplied Google Fonts TTFs (SIL OFL 1.1) — zero external font requests.
const philosopher = localFont({
  src: [
    {
      path: '../../../../packages/ui/fonts/philosopher/Philosopher-Regular.ttf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../../../../packages/ui/fonts/philosopher/Philosopher-Italic.ttf',
      weight: '400',
      style: 'italic',
    },
    {
      path: '../../../../packages/ui/fonts/philosopher/Philosopher-Bold.ttf',
      weight: '700',
      style: 'normal',
    },
    {
      path: '../../../../packages/ui/fonts/philosopher/Philosopher-BoldItalic.ttf',
      weight: '700',
      style: 'italic',
    },
  ],
  variable: '--font-philosopher',
  display: 'swap',
});

// Variable font axis verified: wght 200..800. No italic variant exists or is declared.
const manrope = localFont({
  src: '../../../../packages/ui/fonts/manrope/Manrope-VariableFont_wght.ttf',
  weight: '200 800',
  style: 'normal',
  variable: '--font-manrope',
  display: 'swap',
});

const isProduction = process.env.NEXT_PUBLIC_APP_ENV === 'production';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? brandMetadata.domain),
  title: `${brandMetadata.name} — ${brandMetadata.tagline}`,
  description:
    'AROVYANNT Pvt. Ltd. is an engineering-first technology and software engineering company. Limitless by Nature.',
  robots: isProduction ? { index: true, follow: true } : { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${philosopher.variable} ${manrope.variable}`}>
      <body className="min-h-dvh bg-alabaster font-sans text-pine antialiased">{children}</body>
    </html>
  );
}
