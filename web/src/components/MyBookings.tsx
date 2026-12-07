"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, Booking } from "@/lib/api";
import { rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

const LABELS: Record<string, string> = {
  pending_payment: "Waiting for payment", paid: "Starting", starting: "Starting",
  running: "Running", ended: "Ended", failed: "Failed (refund pending)",
  refunded: "Refunded", expired: "Not paid",
};

export function MyBookings() {
  const { session, loading } = useAuth();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!session) return;
    api<{ bookings: Booking[] }>("/bookings")
      .then((d) => setBookings(d.bookings))
      .catch((e) => setError(e.message));
  }, [session]);

  if (loading) return null;
  if (!session) return <p>Please <Link href="/login?next=/bookings" className="underline">log in</Link>.</p>;
  if (error) return <p className="text-red-600">{error}</p>;
  if (!bookings) return <p className="text-slate-500">Loading…</p>;
  if (bookings.length === 0) return <p>No bookings yet. <Link href="/" className="underline">Pick a GPU</Link>.</p>;

  return (
    <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      {bookings.map((b) => (
        <li key={b.id}>
          <Link href={`/bookings/${b.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50">
            <span>
              <span className="font-medium">{b.gpu.model}</span>
              <span className="text-slate-500"> · {b.hours + b.extra_hours} h · {new Date(b.created_at).toLocaleString()}</span>
            </span>
            <span className="text-sm">
              {LABELS[b.status]} · {rupees(b.total_paid_paise || b.amount_paise)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
