import { HeroSection } from '../components/hero/hero-section';
import { SiteFooter } from '../components/layout/site-footer';
import { SiteHeader } from '../components/layout/site-header';

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-alabaster text-pine">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <HeroSection />
      </main>
      <SiteFooter />
    </div>
  );
}
