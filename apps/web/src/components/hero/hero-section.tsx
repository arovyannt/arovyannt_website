import { HeroDesktop } from './hero-desktop';
import { HeroPhone } from './hero-phone';
import styles from './hero.module.css';

/**
 * Unified responsive hero wrapper switching Desktop/Tablet V4 and Phone V9
 * via pure CSS media query (exact match to prototype outer shell) — zero iframe,
 * zero hydration mismatch, zero layout shift.
 */
export function HeroSection() {
  return (
    <section data-hero-section="true" aria-label="AROVYANNT hero" className={styles.heroRoot}>
      <HeroDesktop />
      <HeroPhone />
    </section>
  );
}
