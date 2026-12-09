"use client";
// "My bookings": the rental happening now on top (big countdown + hour bar),
// then every earlier booking as a row.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, Booking, BookingStatus, paymentsMode } from "@/lib/api";
import { countdown, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";
import { HourBar } from "./HourBar";

const STATUS: Record<BookingStatus, [string, string]> = {
  pending_payment: ["Waiting for payment", "border-warn/30 bg-warn/5 text-warn"],
  paid: ["Starting", "border-warn/30 bg-warn/5 text-warn"],
  starting: ["Starting", "border-warn/30 bg-warn/5 text-warn"],
  running: ["Running", "border-go/30 bg-go/5 text-go"],
  ended: ["Ended", "border-line text-[#cbd5e1]"],
  failed: ["Stopped · refund on its way", "border-sky-300/30 bg-sky-400/10 text-sky-300"],
  refunded: ["Refunded", "border-sky-300/30 bg-sky-400/10 text-sky-300"],
  expired: ["Not paid · cancelled", "border-line text-muted"],
};

export function BookingStatusTag({ status }: { status: BookingStatus }) {
  const [label, style] = STATUS[status];
  const live = status === "running" || status === "paid" || status === "starting";
  return <span className={`tag ${style}`}><span className={`dot ${live ? "animate-pulse" : ""}`} />{label}</span>;
}

// Bookings that belong in the big card at the top
const ACTIVE: BookingStatus[] = ["pending_payment", "paid", "starting", "running"];

export function MyBookings() {
  const { session, loading } = useAuth();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState("");
  const [free, setFree] = useState(false); // testing phase: nothing is charged
  const [now, setNow] = useState(() => Date.now());
  const clockOffset = useRef(0); // server clock minus this device's clock

  const hasActive = !!bookings?.some((b) => ACTIVE.includes(b.status));

  useEffect(() => {
    paymentsMode().then((m) => setFree(m === "free"));
  }, []);

  // Load the list; refresh often while something is running or starting
  useEffect(() => {
    if (!session) return;
    const load = () =>
      api<{ bookings: Booking[] }>("/bookings").then(
        (d) => {
          if (d.bookings[0]?.server_time) {
            clockOffset.current = new Date(d.bookings[0].server_time).getTime() - Date.now();
          }
          setBookings(d.bookings);
          setError("");
        },
        (e) => setError(e.message),
      );
    load();
    const t = setInterval(load, hasActive ? 10_000 : 60_000);
    return () => clearInterval(t);
  }, [session, hasActive]);

  // Tick the countdown every second, only while a rental is active
  useEffect(() => {
    if (!hasActive) return;
    const t = setInterval(() => setNow(Date.now() + clockOffset.current), 1000);
    return () => clearInterval(t);
  }, [hasActive]);

  if (loading) return null;
  if (!session) {
    return (
      <div className="flex flex-col gap-7">
        <PageTitle />
        <div className="card p-8 text-center">
          <p className="text-muted">Log in to see your bookings and notebook links.</p>
          <Link href="/login?next=/bookings" className="btn-accent mt-5">Log in</Link>
        </div>
      </div>
    );
  }

  const active = bookings?.filter((b) => ACTIVE.includes(b.status)) ?? [];
  const earlier = bookings?.filter((b) => !ACTIVE.includes(b.status)) ?? [];

  return (
    <div className="flex flex-col gap-7">
      <PageTitle />
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {bookings === null ? (
        !error && <p className="text-muted">Loading…</p>
      ) : bookings.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          {active.length > 0
            ? active.map((b) => <LiveCard key={b.id} b={b} now={now} free={free} />)
            : <NothingRunning />}
          {earlier.length > 0 && <Earlier bookings={earlier} free={free} />}
        </>
      )}
    </div>
  );
}

function PageTitle() {
  return (
    <div className="enter flex flex-wrap items-end justify-between gap-5">
      <div>
        <h1 className="font-display text-4xl font-bold tracking-tight">My bookings</h1>
        <p className="mt-1.5 text-muted">Your notebook links, time left and saved files, all in one place.</p>
      </div>
      <Link href="/gpus" className="btn-secondary">Rent another GPU</Link>
    </div>
  );
}

// The rental happening now: countdown, hour bar and the main buttons
function LiveCard({ b, now, free }: { b: Booking; now: number; free: boolean }) {
  const total = b.hours + b.extra_hours;
  const ready = b.status === "running" && !!b.notebook_url;
  const msLeft = b.end_time ? new Date(b.end_time).getTime() - now : 0;

  return (
    <div className="card enter border-accent p-6 shadow-[0_30px_80px_-50px_var(--color-accent)] sm:p-7">
      <div className="flex flex-wrap items-center gap-3">
        <BookingStatusTag status={b.status} />
        {b.start_time && <span className="text-sm text-muted">Started {hhmm(b.start_time)}</span>}
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="font-display text-2xl font-semibold">{b.gpu.model} · {b.gpu.vram_gb} GB</p>
          <p className="mt-1 text-sm text-muted">
            {total} {total === 1 ? "hour" : "hours"}
            {ready && b.end_time ? ` · ends at ${hhmm(b.end_time)}` : ""}
          </p>
        </div>
        {ready && (
          <div className="text-right">
            <p className="text-sm text-muted">Time left</p>
            <p className="font-display text-5xl font-bold leading-none tracking-tighter tabular-nums sm:text-6xl">
              {countdown(msLeft)}
            </p>
          </div>
        )}
      </div>

      {ready ? (
        <>
          <div className="mt-5">
            <HourBar start={b.start_time} end={b.end_time} now={now} hours={total} booked={b.hours} />
            <div className="mt-2 flex justify-between text-xs text-muted">
              <span>{b.start_time && hhmm(b.start_time)}</span>
              <span>one bar per paid hour</span>
              <span>{b.end_time && hhmm(b.end_time)}</span>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={b.notebook_url!} target="_blank" rel="noopener noreferrer" className="btn-accent">
              <ExternalIcon />Open notebook
            </a>
            <Link href={`/bookings/${b.id}`} className="btn-secondary">
              Add 1 hour{free ? "" : ` · ${rupees(b.price_per_hour_paise)}`}
            </Link>
            <Link href={`/bookings/${b.id}`} className="btn-secondary">See details</Link>
          </div>
        </>
      ) : (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <p className="flex items-center gap-3 text-sm text-muted">
            {b.status === "pending_payment" ? (
              "Waiting for your payment. The GPU is held for a few minutes."
            ) : (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
                {b.status === "running"
                  ? "Moving you to another GPU. Your files come with you."
                  : "Starting your notebook. Your time starts only when it's ready."}
              </>
            )}
          </p>
          <Link href={`/bookings/${b.id}`} className={b.status === "pending_payment" ? "btn-accent" : "btn-secondary"}>
            {b.status === "pending_payment" ? "Finish payment" : "See details"}
          </Link>
        </div>
      )}
    </div>
  );
}

function NothingRunning() {
  return (
    <div className="card flex flex-wrap items-center gap-5 px-6 py-6 sm:px-7">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-line text-muted">
        <ClockIcon />
      </span>
      <div className="min-w-0 flex-[1_1_260px]">
        <p className="font-semibold">Nothing running right now</p>
        <p className="mt-1 text-sm text-muted">
          Your files from earlier rentals are saved below. Book a GPU and pick up where you left off.
        </p>
      </div>
      <Link href="/gpus" className="btn-accent">Find a GPU</Link>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="card flex flex-col items-center gap-3.5 px-8 py-12 text-center">
      <div className="flex w-44 gap-1.5" aria-hidden="true">
        <span className="h-2.5 flex-1 rounded-full border border-dashed border-[#3a4555]" />
        <span className="h-2.5 flex-1 rounded-full border border-dashed border-[#3a4555]" />
        <span className="h-2.5 flex-1 rounded-full border border-dashed border-[#3a4555]" />
      </div>
      <h2 className="mt-1.5 text-2xl font-semibold">No bookings yet</h2>
      <p className="max-w-md leading-relaxed text-muted">
        Rent a GPU for 1, 2 or 4 hours and you get a Jupyter notebook in your browser.
        Your clock starts only when the notebook is ready.
      </p>
      <Link href="/gpus" className="btn-accent mt-2">Find a GPU</Link>
    </div>
  );
}

// Earlier bookings as rows: date, GPU, time, paid, status
function Earlier({ bookings, free }: { bookings: Booking[]; free: boolean }) {
  const cols = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[90px_minmax(0,1fr)_150px_80px_190px]";
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-3 px-5 pt-5 pb-3.5 sm:px-6">
        <h2 className="text-xl font-semibold">Earlier</h2>
        <span className="text-sm text-muted">Open a rental to download the files it saved</span>
      </div>
      <div className={`${cols} hidden border-t border-line bg-[#10141a] px-5 py-2.5 text-xs text-muted sm:grid sm:px-6`}>
        <span>Date</span><span>GPU</span><span>Time</span><span>Paid</span><span>Status</span>
      </div>
      <ul>
        {bookings.map((b) => (
          <li key={b.id} className="border-t border-line">
            <Link href={`/bookings/${b.id}`} className={`${cols} px-5 py-4 text-sm transition-colors hover:bg-[#171c24] sm:px-6`}>
              <span className="text-muted">
                {new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </span>
              <span className="min-w-0 truncate font-semibold max-sm:order-first max-sm:col-span-2">
                {b.gpu.model} · {b.gpu.vram_gb} GB
              </span>
              <span className="hidden text-muted sm:block">{timeText(b)}</span>
              <span className="hidden font-display font-semibold sm:block">
                {free ? <span className="font-sans font-normal text-muted">Free</span> : rupees(b.total_paid_paise)}
              </span>
              <span className="justify-self-start max-sm:justify-self-end"><RowStatus b={b} free={free} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// "2 h" or "1 h + 1 h added"
function timeText(b: Booking) {
  return b.extra_hours ? `${b.hours} h + ${b.extra_hours} h added` : `${b.hours} h`;
}

// In the list, a refund shows its amount instead of just "Refunded"
function RowStatus({ b, free }: { b: Booking; free: boolean }) {
  if (!free && (b.status === "refunded" || b.status === "failed") && b.refund_due_paise > 0) {
    const done = b.refunded_paise >= b.refund_due_paise;
    return (
      <span className="tag border-sky-300/30 bg-sky-400/10 text-sky-300">
        <span className="dot" />{rupees(b.refund_due_paise)} {done ? "refunded" : "refund on its way"}
      </span>
    );
  }
  return <BookingStatusTag status={b.status} />;
}

function ExternalIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}
