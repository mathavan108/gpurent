"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { supabase } from "@/lib/supabase";

export function Header() {
  const { session, me } = useAuth();
  const path = usePathname();

  const links = [
    { href: "/", label: "Rent a GPU", show: true },
    { href: "/bookings", label: "My bookings", show: !!session },
    { href: "/host", label: "Rent out your GPU", show: true },
    { href: "/admin", label: "Admin", show: !!me?.is_admin },
  ].filter((l) => l.show);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center gap-6 px-5 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <ChipMark />
          GPU Rental
        </Link>

        <nav className="hidden items-center gap-1 text-sm sm:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href}
                  className={`rounded-md px-2.5 py-1.5 ${active(l.href) ? "bg-ink/5 text-ink" : "text-muted hover:text-ink"}`}>
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3 text-sm">
          {session ? (
            <>
              <span className="hidden max-w-48 truncate text-muted md:inline" title={session.user.email}>
                {session.user.email}
              </span>
              <button onClick={() => supabase?.auth.signOut()} className="text-muted hover:text-ink">
                Log out
              </button>
            </>
          ) : (
            <Link href="/login" className="btn-primary py-1.5">Log in</Link>
          )}
        </div>
      </div>

      {/* phones: the same links as a scrollable row */}
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2 text-sm sm:hidden">
        {links.map((l) => (
          <Link key={l.href} href={l.href}
                className={`shrink-0 rounded-md px-2.5 py-1.5 ${active(l.href) ? "bg-ink/5 text-ink" : "text-muted"}`}>
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

// A tiny chip drawing: a square with pins on each side
function ChipMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="4.5" y="4.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <rect x="8" y="8" width="4" height="4" fill="var(--color-accent)" />
      {[7, 10, 13].map((p) => (
        <g key={p} stroke="currentColor" strokeWidth="1.5">
          <line x1={p} y1="1.5" x2={p} y2="4.5" /><line x1={p} y1="15.5" x2={p} y2="18.5" />
          <line x1="1.5" y1={p} x2="4.5" y2={p} /><line x1="15.5" y1={p} x2="18.5" y2={p} />
        </g>
      ))}
    </svg>
  );
}
