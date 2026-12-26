import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import type { ReactNode } from 'react';
import { brandMetadata } from '@arovyannt/ui';
import './globals.css';

// Admin application uses Manrope exclusively (Master Handoff v1.2).
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: `${brandMetadata.name} Admin — Foundation Shell`,
  description: 'Independently deployable AROVYANNT admin and CMS shell.',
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
