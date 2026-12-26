import type { Metadata } from 'next';
import { Manrope, Philosopher } from 'next/font/google';
import type { ReactNode } from 'react';
import { brandMetadata } from '@arovyannt/ui';
import './globals.css';

const philosopher = Philosopher({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-philosopher',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

const isProduction = process.env.NEXT_PUBLIC_APP_ENV === 'production';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? brandMetadata.domain),
  title: `${brandMetadata.name} — ${brandMetadata.tagline}`,
  description:
    'AROVYANNT is an engineering-first technology and software engineering company. Limitless by Nature.',
  robots: isProduction ? { index: true, follow: true } : { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${philosopher.variable} ${manrope.variable}`}>
      <body className="min-h-dvh bg-alabaster font-sans text-pine antialiased">{children}</body>
    </html>
  );
}
