"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { supabase } from "@/lib/supabase";

export function Header() {
  const { session, me } = useAuth();
  const path = usePathname();

  const links = [
    { href: "/gpus", label: "Find a GPU", show: true },
    { href: "/bookings", label: "My bookings", show: !!session },
    { href: "/host", label: "Rent out your GPU", show: true },
    { href: "/admin", label: "Admin", show: !!me?.is_admin },
  ].filter((l) => l.show);
  const current = (href: string) => (path.startsWith(href) ? "page" : undefined);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-7 px-5 py-3.5">
        <Link href="/" className="flex items-center gap-2.5 font-display text-lg font-bold hover:text-ink">
          <ChipMark />
          gpurent
        </Link>

        <nav className="hidden items-center gap-6 sm:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="navlink" aria-current={current(l.href)}>{l.label}</Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-4 text-sm">
          {session ? (
            <>
              <span className="hidden max-w-48 truncate text-muted md:inline" title={session.user.email}>
                {session.user.email}
              </span>
              <button onClick={() => supabase?.auth.signOut()} className="navlink">Log out</button>
            </>
          ) : (
            <>
              <Link href="/login" className="navlink hidden sm:inline">Log in</Link>
              <Link href="/login?next=/gpus" className="btn-accent px-4 py-2">Start renting →</Link>
            </>
          )}
        </div>
      </div>

      {/* phones: the same links as a scrollable row */}
      <nav className="flex gap-5 overflow-x-auto px-5 pb-3 sm:hidden">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="navlink shrink-0" aria-current={current(l.href)}>{l.label}</Link>
        ))}
      </nav>
    </header>
  );
}

// A tiny chip drawing: a square with pins on each side
function ChipMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="3" />
      <rect x="9" y="9" width="6" height="6" rx="1" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </svg>
  );
}
