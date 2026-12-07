"use client";
// One booking: pay, wait for start, notebook link, countdown with 10/5-minute warnings,
// "Extend 1 hour", files download, refund info.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, Booking, Checkout, paymentsMode } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { countdown, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";
import { BookingStatusTag } from "./MyBookings";

export function BookingDetail() {
  const { id } = useParams<{ id: string }>();
  const { session, loading } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [free, setFree] = useState(false); // testing phase: nothing is charged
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

  useEffect(() => {
    paymentsMode().then((m) => setFree(m === "free"));
  }, []);

  // Tick the countdown every second
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + clockOffset.current), 1000);
    return () => clearInterval(t);
  }, []);

  if (loading) return null;
  if (!session) {
    return <p className="text-muted"><Link href="/login" className="text-ink underline underline-offset-2">Log in</Link> to see this booking.</p>;
  }
  if (error && !booking) return <p className="text-danger">{error}</p>;
  if (!booking || now === null) return <p className="text-muted">Loading…</p>;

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
  const copyLink = (url: string) => navigator.clipboard.writeText(url).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  });

  const b = booking;
  const msLeft = b.end_time ? new Date(b.end_time).getTime() - now : 0;
  const totalHours = b.hours + b.extra_hours;
  const starting = b.status === "paid" || b.status === "starting" || (b.status === "running" && !b.notebook_url);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/bookings" className="text-sm text-muted hover:text-ink">← My bookings</Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{b.gpu.model}</h1>
          <BookingStatusTag status={b.status} />
        </div>
        <p className="mt-1 font-mono text-xs text-muted">
          {b.gpu.vram_gb} GB VRAM · {totalHours} h{free ? " · free while testing" : ` · ${rupees(b.price_per_hour_paise)}/h · paid ${rupees(b.total_paid_paise)}`}
        </p>
      </div>

      <Progress b={b} />

      {b.status === "pending_payment" && (
        <div className="card p-6">
          <p className="font-medium">Waiting for your payment of {rupees(b.amount_paise)}</p>
          <p className="mt-1 text-sm text-muted">The GPU is held for you for a few minutes. If the UPI window closed, open it again.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            {b.checkout && (
              <button disabled={busy} onClick={() => payNow(b.checkout!)} className="btn-accent">
                Pay {rupees(b.amount_paise)} with UPI
              </button>
            )}
            <button disabled={busy} onClick={cancel} className="btn-secondary">Cancel booking</button>
          </div>
        </div>
      )}

      {starting && (
        <div className="card p-6">
          <div className="flex items-center gap-3">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
            <p className="font-medium">
              {b.status === "running" ? "Moving you to another GPU…" : "Starting your notebook…"}
            </p>
          </div>
          <p className="mt-2 text-sm text-muted">
            {b.status === "running"
              ? "The first machine went offline. Your saved files come with you and the lost minutes are added back."
              : "Payment received. This usually takes about a minute. Your time starts only when the notebook is ready."}
          </p>
        </div>
      )}

      {b.status === "running" && b.notebook_url && (
        <>
          {msLeft <= 10 * 60_000 && (
            <div className={`rounded-lg border px-4 py-3 text-sm ${
              msLeft <= 5 * 60_000 ? "border-danger/30 bg-danger/10 text-danger" : "border-warn/30 bg-warn/5 text-warn"
            }`} role="status">
              <b>{msLeft <= 5 * 60_000 ? "Under 5 minutes left." : "Under 10 minutes left."}</b>{" "}
              Save your work or add an hour. Files in /workspace are saved automatically at the end.
            </div>
          )}
          <div className="card p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="label">Time left</p>
                <p className="font-mono text-5xl font-semibold tabular-nums tracking-tight">{countdown(msLeft)}</p>
              </div>
              <p className="font-mono text-sm text-muted">ends at {hhmm(b.end_time!)}</p>
            </div>
            <TimeBar start={b.start_time} end={b.end_time} now={now} />

            <div className="mt-6 flex flex-wrap gap-3">
              <a href={b.notebook_url} target="_blank" rel="noopener noreferrer" className="btn-accent">
                Open notebook ↗
              </a>
              <button onClick={() => copyLink(b.notebook_url!)} className="btn-secondary">
                {copied ? "Link copied" : "Copy link"}
              </button>
              <button disabled={busy || msLeft < 60_000} onClick={extend} className="btn-secondary">
                + 1 hour{free ? "" : ` · ${rupees(b.price_per_hour_paise)}`}
              </button>
            </div>
            <p className="mt-4 text-xs text-muted">
              Anyone with the link can use your notebook, so keep it to yourself.
            </p>
          </div>
        </>
      )}

      {b.status === "ended" && (
        <div className="card p-6">
          <p className="font-medium">Session ended{b.end_time ? ` at ${hhmm(b.end_time)}` : ""}.</p>
          {b.failure_reason && <p className="mt-1 text-sm text-muted">{b.failure_reason}</p>}
          <RefundInfo b={b} />
          <div className="mt-5 flex flex-wrap gap-3">
            <button disabled={busy} onClick={download} className="btn-primary">Download my files (.tar.gz)</button>
            <Link href="/gpus" className="btn-secondary">Book again</Link>
          </div>
        </div>
      )}

      {(b.status === "failed" || b.status === "refunded") && (
        <div className="card p-6">
          <p className="font-medium">This rental didn&apos;t work out.</p>
          {b.failure_reason && <p className="mt-1 text-sm text-muted">{b.failure_reason}</p>}
          <RefundInfo b={b} />
          {b.start_time && (
            <button disabled={busy} onClick={download} className="btn-secondary mt-5">
              Download my files (.tar.gz)
            </button>
          )}
        </div>
      )}

      {b.status === "expired" && (
        <div className="card p-6 text-sm">
          <p className="font-medium">Not paid in time, so this booking was cancelled.</p>
          <p className="mt-1 text-muted">Nothing was charged. <Link href="/gpus" className="text-ink underline underline-offset-2">Pick a GPU again</Link></p>
        </div>
      )}

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
    </div>
  );
}

// Paid -> Starting -> Running -> Done, as four small steps
function Progress({ b }: { b: Booking }) {
  if (["expired", "failed", "refunded"].includes(b.status)) return null;
  const steps = ["Paid", "Starting", "Running", "Done"];
  const at =
    b.status === "pending_payment" ? -1
    : b.status === "paid" || b.status === "starting" || (b.status === "running" && !b.notebook_url) ? 1
    : b.status === "running" ? 2
    : 3;
  return (
    <ol className="grid grid-cols-4 gap-2 text-xs">
      {steps.map((s, i) => (
        <li key={s}>
          <div className={`h-1 rounded-full ${i <= at ? "bg-ink" : "bg-line"}`} />
          <p className={`mt-1.5 ${i === at ? "font-medium text-ink" : "text-muted"}`}>{s}</p>
        </li>
      ))}
    </ol>
  );
}

function TimeBar({ start, end, now }: { start: string | null; end: string | null; now: number }) {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  const used = Math.min(1, Math.max(0, (now - s) / (e - s)));
  return (
    <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
      <div className={`h-full ${used > 0.9 ? "bg-accent" : "bg-ink"}`} style={{ width: `${used * 100}%` }} />
    </div>
  );
}

function RefundInfo({ b }: { b: Booking }) {
  if (b.refund_due_paise === 0) return null;
  const done = b.refunded_paise >= b.refund_due_paise;
  return (
    <p className="mt-3 rounded-md bg-paper px-3 py-2 text-sm">
      {done
        ? <>Refund of <b className="font-mono">{rupees(b.refunded_paise)}</b> sent to your UPI account. Banks take 5–7 days to show it.</>
        : <>Refund of <b className="font-mono">{rupees(b.refund_due_paise)}</b> is on its way. Nothing for you to do.</>}
    </p>
  );
}
