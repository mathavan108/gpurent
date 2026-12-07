"use client";
// One booking: pay, wait for start, notebook link, countdown with 10/5-minute warnings,
// "Extend 1 hour", files download, refund info.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, Booking, Checkout } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { countdown, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

export function BookingDetail() {
  const { id } = useParams<{ id: string }>();
  const { session, loading } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const clockOffset = useRef(0); // server clock minus this device's clock

  const load = useCallback(
    () =>
      api<Booking>(`/bookings/${id}`).then(
        (b) => {
          clockOffset.current = new Date(b.server_time).getTime() - Date.now();
          setBooking(b);
          setNow(Date.now() + clockOffset.current);
          setError("");
        },
        (e) => setError(e instanceof Error ? e.message : "Could not load booking"),
      ),
    [id],
  );

  // Refresh from the server: fast while starting, slower otherwise
  const status = booking?.status;
  const waiting = status === "paid" || status === "starting" || (status === "running" && !booking?.notebook_url);
  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, waiting ? 3000 : 10_000);
    return () => clearInterval(t);
  }, [session, load, waiting]);

  // Tick the countdown every second
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + clockOffset.current), 1000);
    return () => clearInterval(t);
  }, []);

  if (loading) return null;
  if (!session) return <p>Please <Link href="/login" className="underline">log in</Link>.</p>;
  if (error && !booking) return <p className="text-red-600">{error}</p>;
  if (!booking || now === null) return <p className="text-slate-500">Loading…</p>;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }
  const email = session.user.email ?? "";
  const payNow = (c: Checkout) => run(() => pay(c, email));
  const extend = () => run(async () => {
    const { checkout } = await api<{ checkout: Checkout }>(`/bookings/${id}/extend`, { method: "POST" });
    await pay(checkout, email);
  });
  const cancel = () => run(() => api(`/bookings/${id}/cancel`, { method: "POST" }));
  const download = () => run(async () => {
    const { url } = await api<{ url: string }>(`/bookings/${id}/files`);
    window.location.href = url;
  });

  const b = booking;
  const msLeft = b.end_time ? new Date(b.end_time).getTime() - now : 0;
  const totalHours = b.hours + b.extra_hours;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/bookings" className="text-sm text-slate-500 hover:underline">← My bookings</Link>
        <h1 className="mt-1 text-2xl font-semibold">{b.gpu.model} · {b.gpu.vram_gb} GB</h1>
        <p className="text-sm text-slate-500">
          {totalHours} hour{totalHours > 1 ? "s" : ""} · paid {rupees(b.total_paid_paise)}
        </p>
      </div>

      {b.status === "pending_payment" && (
        <Card>
          <p>Waiting for payment of <b>{rupees(b.amount_paise)}</b>. The GPU is held for you for a few minutes.</p>
          <div className="mt-4 flex gap-3">
            {b.checkout && (
              <button disabled={busy} onClick={() => payNow(b.checkout!)} className="btn-primary">
                Pay {rupees(b.amount_paise)} with UPI
              </button>
            )}
            <button disabled={busy} onClick={cancel} className="btn-secondary">Cancel</button>
          </div>
        </Card>
      )}

      {(b.status === "paid" || b.status === "starting" || (b.status === "running" && !b.notebook_url)) && (
        <Card>
          <div className="flex items-center gap-3">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
            <p>
              {b.status === "running"
                ? "Moving your notebook to another GPU (your saved files come with it)…"
                : "Payment received. Starting your notebook… this takes about a minute."}
            </p>
          </div>
          <p className="mt-2 text-sm text-slate-500">Your time starts when the notebook is ready.</p>
        </Card>
      )}

      {b.status === "running" && b.notebook_url && (
        <>
          {msLeft <= 10 * 60_000 && (
            <div className={`rounded-lg px-4 py-3 font-medium ${
              msLeft <= 5 * 60_000 ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
            }`}>
              {msLeft <= 5 * 60_000 ? "Less than 5 minutes left!" : "Less than 10 minutes left."} Save your work
              or extend. Files in /workspace are saved automatically when time ends.
            </div>
          )}
          <Card>
            <p className="text-sm text-slate-500">Time left</p>
            <p className="font-mono text-4xl font-semibold tabular-nums">{countdown(msLeft)}</p>
            <p className="text-sm text-slate-500">Ends at {hhmm(b.end_time!)}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <a href={b.notebook_url} target="_blank" rel="noopener noreferrer" className="btn-primary">
                Open Jupyter notebook ↗
              </a>
              <button disabled={busy || msLeft < 60_000} onClick={extend} className="btn-secondary">
                Extend 1 hour ({rupees(b.price_per_hour_paise)})
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Keep this link private: anyone with it can use your notebook.
            </p>
          </Card>
        </>
      )}

      {b.status === "ended" && (
        <Card>
          <p className="font-medium">Session ended{b.end_time ? ` at ${hhmm(b.end_time)}` : ""}.</p>
          {b.failure_reason && <p className="mt-1 text-sm text-slate-500">{b.failure_reason}</p>}
          <RefundInfo b={b} />
          <button disabled={busy} onClick={download} className="btn-secondary mt-4">
            Download my files (.tar.gz)
          </button>
        </Card>
      )}

      {(b.status === "failed" || b.status === "refunded") && (
        <Card>
          <p className="font-medium text-red-700">Something went wrong: {b.failure_reason}</p>
          <RefundInfo b={b} />
          {b.start_time && (
            <button disabled={busy} onClick={download} className="btn-secondary mt-4">
              Download my files (.tar.gz)
            </button>
          )}
        </Card>
      )}

      {b.status === "expired" && (
        <Card><p>This booking was not paid in time and was cancelled. Nothing was charged.</p></Card>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function RefundInfo({ b }: { b: Booking }) {
  if (b.refund_due_paise === 0) return null;
  const done = b.refunded_paise >= b.refund_due_paise;
  return (
    <p className="mt-2 text-sm">
      {done
        ? `Refund of ${rupees(b.refunded_paise)} sent to your UPI account (arrives in a few days).`
        : `Refund of ${rupees(b.refund_due_paise)} is being processed.`}
    </p>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">{children}</div>;
}
