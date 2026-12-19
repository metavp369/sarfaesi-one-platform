import { Wordmark } from '@sarfaesi/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Mirrors ARCH §2.1 D. Each entry is gated by a permission once its module ships.
const NAV = [
  { href: '/', label: 'Dashboard', permission: 'admin:dashboard' },
  { href: '/verification', label: 'Verification queue', permission: 'asset:verify' },
  { href: '/assets', label: 'Assets', permission: 'asset:manage' },
  { href: '/sources', label: 'Source integrations', permission: 'source:manage' },
  { href: '/users', label: 'Users and roles', permission: 'user:manage' },
  { href: '/professionals', label: 'Professional verification', permission: 'professional:verify' },
  { href: '/subscriptions', label: 'Subscriptions', permission: 'subscription:manage' },
  { href: '/content', label: 'Content', permission: 'content:manage' },
  { href: '/audit', label: 'Audit log', permission: 'audit:read' },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <aside className="w-64 shrink-0 bg-surface-inverse p-6 text-text-inverse">
        <Wordmark inverse />
        <p className="mt-1 text-xs uppercase tracking-wider text-navy-200">Control centre</p>
        <nav className="mt-8 flex flex-col gap-1 text-sm">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-2 text-navy-100 hover:bg-navy-700"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
