import { brandMetadata } from '@arovyannt/ui';
import { FooterWordmark } from './footer-wordmark';

/**
 * Dark Pine public footer (Milestone 03 final approved layout).
 *
 * Hierarchy & rules:
 * - Continuous dark Pine (#0B2E1E) background with no plaque, card, or border on the wordmark.
 * - Gold "LIMITLESS BY NATURE" eyebrow + two-line Philosopher tagline.
 * - Structured contact area with functional `tel:` and `mailto:` links only.
 *   (No website URL, unconfirmed office address, pending social notices, empty nav groups,
 *   unnecessary company-name repetition, or non-functional legal links — legal pages in M10.)
 * - Subtle horizontal divider + large horizontally centred monochromatic Alabaster (#F6F5F0)
 *   transparent derivative of the original `Arovyannt_NameOnly_transparent.png` artwork
 *   with strictly alpha-masked organic Mint & Gold contour ripples.
 * - Bottom bar: desktop left copyright, right plain non-interactive legal text; stacked on mobile.
 */
export function SiteFooter() {
  return (
    <footer id="site-footer" className="bg-pine text-alabaster">
      <div className="mx-auto max-w-6xl px-6 pt-16 pb-8 sm:px-8 sm:pt-20 sm:pb-10 lg:px-10">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:items-end md:gap-12">
          <div className="flex flex-col gap-3 md:col-span-7">
            <p className="font-sans text-xs font-semibold tracking-[0.22em] text-gold uppercase">
              {brandMetadata.philosophy}
            </p>
            <p className="font-heading text-3xl leading-[1.15] font-normal text-alabaster sm:text-4xl lg:text-[2.75rem]">
              Innovating Today.
              <br />
              Enriching Tomorrow.
            </p>
          </div>

          <div className="flex flex-col gap-4 md:col-span-5 md:items-end md:text-right">
            <p className="font-sans text-xs font-semibold tracking-[0.2em] text-gold uppercase">
              Contact
            </p>
            <address className="flex flex-col gap-2 font-sans text-base not-italic leading-relaxed text-alabaster">
              <a
                href={brandMetadata.phoneHref}
                className="transition-colors hover:text-gold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mint"
              >
                {brandMetadata.phoneDisplay}
              </a>
              <a
                href={brandMetadata.emailHref}
                className="transition-colors hover:text-gold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mint"
              >
                {brandMetadata.email}
              </a>
            </address>
          </div>
        </div>

        <hr className="mt-12 mb-10 border-t border-border-gold/45 sm:mt-16 sm:mb-12" />

        <div className="flex justify-center py-4 sm:py-8">
          <FooterWordmark />
        </div>

        <hr className="mt-10 border-t border-border-gold/30 sm:mt-12" />

        <div className="flex flex-col items-center gap-2 pt-6 text-center font-sans text-xs tracking-wide text-alabaster/90 sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <p>© 2026 {brandMetadata.legalName} All rights reserved.</p>
          <p>Privacy Policy · Terms &amp; Conditions</p>
        </div>
      </div>
    </footer>
  );
}
