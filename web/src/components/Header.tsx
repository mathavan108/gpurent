"use client";
import Link from "next/link";
import { useAuth } from "./AuthProvider";
import { supabase } from "@/lib/supabase";

export function Header() {
  const { session, me } = useAuth();
  return (
    <header className="border-b border-slate-200 bg-white">
      <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
        <Link href="/" className="text-base font-semibold text-slate-900">
          GPU Rental
        </Link>
        <Link href="/" className="text-slate-600 hover:text-slate-900">Rent a GPU</Link>
        <Link href="/host" className="text-slate-600 hover:text-slate-900">Rent out your GPU</Link>
        {session && (
          <Link href="/bookings" className="text-slate-600 hover:text-slate-900">My bookings</Link>
        )}
        {me?.is_admin && (
          <Link href="/admin" className="font-medium text-purple-700 hover:text-purple-900">Admin</Link>
        )}
        <div className="ml-auto flex items-center gap-3">
          {session ? (
            <>
              <span className="hidden text-slate-500 sm:inline">{session.user.email}</span>
              <button onClick={() => supabase?.auth.signOut()} className="text-slate-600 hover:text-slate-900">
                Log out
              </button>
            </>
          ) : (
            <Link href="/login" className="rounded-md bg-slate-900 px-3 py-1.5 text-white">Log in</Link>
          )}
        </div>
      </nav>
    </header>
  );
}
