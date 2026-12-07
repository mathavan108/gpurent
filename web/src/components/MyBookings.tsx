"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, Booking, BookingStatus } from "@/lib/api";
import { rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

const STATUS: Record<BookingStatus, [string, string]> = {
  pending_payment: ["Waiting for payment", "border-warn/30 bg-warn/5 text-warn"],
  paid: ["Starting", "border-warn/30 bg-warn/5 text-warn"],
  starting: ["Starting", "border-warn/30 bg-warn/5 text-warn"],
  running: ["Running", "border-go/30 bg-go/5 text-go"],
  ended: ["Ended", "border-line text-muted"],
  failed: ["Failed · refund pending", "border-danger/30 bg-danger/10 text-danger"],
  refunded: ["Refunded", "border-line text-muted"],
  expired: ["Not paid", "border-line text-muted"],
};

export function BookingStatusTag({ status }: { status: BookingStatus }) {
  const [label, style] = STATUS[status];
  return <span className={`tag ${style}`}><span className="dot" />{label}</span>;
}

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
  if (!session) {
    return (
      <p className="text-muted">
        <Link href="/login?next=/bookings" className="text-ink underline underline-offset-2">Log in</Link> to see your bookings.
      </p>
    );
  }
  if (error) return <p className="text-danger">{error}</p>;
  if (!bookings) return <p className="text-muted">Loading…</p>;
  if (bookings.length === 0) {
    return (
      <div className="card p-6 text-sm">
        <p className="font-medium">No bookings yet.</p>
        <p className="mt-1 text-muted">
          When you rent a GPU it shows up here, with the notebook link and your saved files.{" "}
          <Link href="/gpus" className="text-ink underline underline-offset-2">Find a GPU</Link>
        </p>
      </div>
    );
  }

  return (
    <ul className="card divide-y divide-line">
      {bookings.map((b) => {
        const hours = b.hours + b.extra_hours;
        return (
          <li key={b.id}>
            <Link href={`/bookings/${b.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 hover:bg-paper/60">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{b.gpu.model}</p>
                <p className="font-mono text-xs text-muted">
                  {new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  {" · "}{hours} h · {rupees(b.total_paid_paise || b.amount_paise)}
                </p>
              </div>
              <BookingStatusTag status={b.status} />
              <span className="text-muted" aria-hidden="true">→</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
