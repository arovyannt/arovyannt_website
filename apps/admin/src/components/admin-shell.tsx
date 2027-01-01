'use client';

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  ChevronRight,
  FileSearch,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { PermissionKey } from '@arovyannt/contracts';
import { formatRoleLabel } from '../lib/format';
import { BrandEmblem } from './brand-emblem';
import { SignOutDialog } from './sign-out-dialog';

interface NavItem {
  href: string;
  label: string;
  permission: PermissionKey;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Overview', permission: 'admin:overview:read', icon: LayoutDashboard },
  { href: '/content', label: 'Content', permission: 'content:read', icon: FileText },
  { href: '/media', label: 'Media Library', permission: 'media:read', icon: ImageIcon },
  { href: '/access', label: 'Access Control', permission: 'access:users:read', icon: Users },
  { href: '/governance', label: 'Governance', permission: 'governance:requests:read', icon: Scale },
  { href: '/audit', label: 'Audit Trail', permission: 'audit:events:read', icon: FileSearch },
  { href: '/notifications', label: 'Notifications', permission: 'notifications:read', icon: Bell },
  {
    href: '/security',
    label: 'Security & Sessions',
    permission: 'settings:security:manage',
    icon: ShieldCheck,
  },
];

export interface AdminShellProps {
  user: {
    name: string;
    email: string;
    roles: string[];
    permissions: PermissionKey[];
    unreadCount: number;
  };
  children: ReactNode;
}

export function AdminShell({ user, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [navIntent, setNavIntent] = useState<{ targetHref: string; fromPathname: string } | null>(
    null,
  );
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pendingHref =
    navIntent && navIntent.fromPathname === pathname && navIntent.targetHref !== pathname
      ? navIntent.targetHref
      : null;

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

  function handleNavClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    setMobileOpen(false);
    // Ignore modified or non-primary clicks (new tab/window).
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    if (pathname === href) {
      setNavIntent(null);
      return;
    }
    setNavIntent({ targetHref: href, fromPathname: pathname });
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
    }
    pendingTimerRef.current = setTimeout(() => {
      setNavIntent(null);
      pendingTimerRef.current = null;
    }, 10_000);
  }

  const visibleNav = NAV_ITEMS.filter((item) => user.permissions.includes(item.permission));
  const canReadNotifications = user.permissions.includes('notifications:read');
  const canManageSecurity = user.permissions.includes('settings:security:manage');
  const currentItem = visibleNav.find((item) =>
    item.href === '/' ? pathname === '/' : pathname.startsWith(item.href),
  );
  const roleLabel = user.roles.map((r) => formatRoleLabel(r)).join(', ') || 'Authorized';

  async function performSignOut() {
    try {
      await fetch('/api/auth/signout', { method: 'POST' });
    } finally {
      setSignOutOpen(false);
      router.push('/sign-in');
      router.refresh();
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-pine text-alabaster">
      <div>
        <div className="flex items-center justify-between border-b border-alabaster/10 px-4 py-4">
          <Link
            href="/"
            onClick={(e) => handleNavClick(e, '/')}
            className="flex items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <BrandEmblem size={36} priority alt="AROVYANNT emblem" />
            <Image
              src="/images/brand/arovyannt-wordmark-alabaster.webp"
              alt="AROVYANNT"
              width={144}
              height={18}
              unoptimized
              className="h-auto w-32 object-contain opacity-100"
              priority
            />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-sm p-1.5 text-alabaster hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold lg:hidden"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <p className="px-5 pt-5 pb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">
          Console
        </p>
        <nav aria-label="Primary navigation" className="flex flex-col gap-1 px-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            const isPending = pendingHref === item.href && !active;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                aria-busy={isPending ? true : undefined}
                onClick={(e) => handleNavClick(e, item.href)}
                className={`flex items-center justify-between rounded-sm px-3 py-2.5 font-sans text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  active
                    ? 'border-l-2 border-gold bg-pine-hover text-alabaster'
                    : isPending
                      ? 'border-l-2 border-mint bg-pine-hover/70 text-alabaster'
                      : 'text-alabaster/85 hover:bg-pine-hover hover:text-alabaster'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`size-4 shrink-0 ${
                      active
                        ? 'text-gold'
                        : isPending
                          ? 'text-mint motion-safe:animate-pulse'
                          : 'text-mint'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
                {item.href === '/notifications' && user.unreadCount > 0 ? (
                  <span className="rounded-full bg-mint px-2 py-0.5 font-sans text-[11px] font-bold text-pine tabular-nums">
                    {user.unreadCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-alabaster/10 p-4">
        <div className="rounded-sm bg-pine-hover/70 p-3">
          <p className="truncate font-sans text-xs font-semibold text-alabaster">{user.name}</p>
          <p className="truncate font-sans text-[11px] text-alabaster/80">{user.email}</p>
          <p className="mt-1 font-sans text-[11px] font-medium tracking-wide text-gold">
            {roleLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSignOutOpen(true)}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-sm border border-alabaster/20 px-3 py-2 font-sans text-xs font-semibold text-alabaster transition hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-alabaster text-pine">
      <a
        href="#main-content"
        className="sr-only fixed top-3 left-3 z-50 rounded-sm bg-pine px-4 py-2 font-sans text-sm font-semibold text-alabaster focus:not-sr-only focus:outline-2 focus:outline-offset-2 focus:outline-gold"
      >
        Skip to main content
      </a>

      {/* Desktop fixed sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-border-subtle lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-pine/60"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] shadow-2xl">{sidebarContent}</aside>
        </div>
      ) : null}

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border-subtle bg-surface-white/95 px-4 backdrop-blur-sm sm:px-6">
          {pendingHref ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-gold/40 motion-safe:animate-pulse"
            >
              <span className="sr-only">Loading selected section…</span>
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-sm border border-border-subtle p-2 text-pine hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine lg:hidden"
            >
              <Menu className="size-4" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 font-sans text-xs">
              <Link
                href="/"
                onClick={(e) => handleNavClick(e, '/')}
                className="font-medium text-text-secondary hover:text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              >
                Admin
              </Link>
              {currentItem && currentItem.href !== '/' ? (
                <>
                  <ChevronRight className="size-3.5 text-sage" aria-hidden="true" />
                  <span className="font-semibold text-pine">{currentItem.label}</span>
                </>
              ) : (
                <>
                  <ChevronRight className="size-3.5 text-sage" aria-hidden="true" />
                  <span className="font-semibold text-pine">Overview</span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {canReadNotifications ? (
              <Link
                href="/notifications"
                onClick={(e) => handleNavClick(e, '/notifications')}
                className="relative flex items-center gap-1.5 rounded-sm border border-border-subtle px-2.5 py-1.5 font-sans text-xs font-medium text-pine hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                aria-label={`Notifications, ${user.unreadCount} unread`}
              >
                <Bell className="size-3.5 text-sage" aria-hidden="true" />
                <span className="hidden sm:inline">Notifications</span>
                {user.unreadCount > 0 ? (
                  <span className="rounded-full bg-pine px-1.5 py-0.5 text-[10px] font-bold text-mint tabular-nums">
                    {user.unreadCount}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {canManageSecurity ? (
              <Link
                href="/security"
                onClick={(e) => handleNavClick(e, '/security')}
                className="hidden rounded-sm border border-border-subtle px-2.5 py-1.5 font-sans text-xs font-medium text-pine hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine sm:inline-block"
              >
                {user.name}
              </Link>
            ) : (
              <span className="hidden font-sans text-xs font-medium text-text-secondary sm:inline-block">
                {user.name}
              </span>
            )}
          </div>
        </header>

        <main
          id="main-content"
          className="ar-admin-enter mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>
      </div>

      <SignOutDialog
        open={signOutOpen}
        onCancel={() => setSignOutOpen(false)}
        onConfirm={performSignOut}
      />
    </div>
  );
}
