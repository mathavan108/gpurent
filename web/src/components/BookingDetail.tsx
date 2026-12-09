"use client";
// One booking: pay, wait for start, notebook link, countdown with 10/5-minute warnings,
// "Add 1 hour", files download, refund info. Details sit in a side column.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, Booking, Checkout, paymentsMode } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { countdown, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";
import { BookingStatusTag } from "./MyBookings";
import { HourBar } from "./HourBar";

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
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <p className="text-muted">Log in to see this booking.</p>
        <Link href="/login" className="btn-accent mt-5">Log in</Link>
      </div>
    );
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
  const live = b.status === "running" && !!b.notebook_url;
  const under5 = live && msLeft <= 5 * 60_000;
  const under10 = live && msLeft <= 10 * 60_000;

  return (
    <div className="flex flex-col gap-6">
      <div className="enter">
        <Link href="/bookings" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          My bookings
        </Link>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-4xl font-bold tracking-tight">{b.gpu.model} · {b.gpu.vram_gb} GB</h1>
          <BookingStatusTag status={b.status} />
        </div>
      </div>

      <Progress b={b} />

      <div className="flex flex-wrap items-start gap-6">
        {/* Main column: what to do right now */}
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          {under10 && (
            <div
              role="status"
              className={`flex items-start gap-3 rounded-2xl border px-4.5 py-3.5 text-sm leading-relaxed ${
                under5 ? "border-danger/35 bg-danger/10 text-danger" : "border-warn/30 bg-warn/5 text-warn"
              }`}
            >
              <ClockIcon />
              <span>
                <b>{under5 ? "Under 5 minutes left." : "Under 10 minutes left."}</b>{" "}
                Save your work or add an hour. Everything in /workspace is saved automatically when the time ends.
              </span>
            </div>
          )}

          {b.status === "pending_payment" && (
            <div className="card p-7">
              <p className="font-display text-xl font-semibold">Waiting for your payment of {rupees(b.amount_paise)}</p>
              <p className="mt-2 leading-relaxed text-muted">
                We&apos;re holding this GPU for you for a few minutes. If the UPI window closed, open it again.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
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
            <div className="card p-7">
              <p className="font-display text-xl font-semibold">
                {b.status === "running" ? "Moving you to another GPU" : "Starting your notebook"}
              </p>
              <p className="mt-2 text-muted">
                {b.status === "running"
                  ? "The first machine went offline. Your saved files come with you and the lost minutes are added back."
                  : "Usually takes about a minute. You can leave this page open."}
              </p>
              <ul className="mt-6 flex flex-col gap-3.5 text-[15px]">
                <li className="flex items-center gap-3">
                  <span className="flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full bg-accent text-paper">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
                  </span>
                  {free ? "Booking confirmed" : "Payment received"}
                </li>
                <li className="flex items-center gap-3">
                  <span className="h-5.5 w-5.5 shrink-0 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
                  {b.status === "running" ? "Restoring your files on a new GPU" : "Setting up your private notebook"}
                </li>
                <li className="flex items-center gap-3 text-muted">
                  <span className="h-5.5 w-5.5 shrink-0 rounded-full border border-dashed border-[#3a4555]" />
                  {b.status === "running"
                    ? "Lost minutes are added back to your time"
                    : `Your ${totalHours} ${totalHours === 1 ? "hour starts" : "hours start"} when it's ready, not before`}
                </li>
              </ul>
            </div>
          )}

          {live && (
            <div
              className={`card p-7 shadow-[0_30px_80px_-50px_var(--color-accent)] ${under5 ? "border-danger/50" : "border-accent"}`}
            >
              <div className="flex flex-wrap items-end justify-between gap-5">
                <div>
                  <p className="text-sm text-muted">Time left</p>
                  <p className={`mt-1 font-display text-6xl font-bold leading-none tracking-tighter tabular-nums sm:text-[88px] ${under5 ? "text-danger" : ""}`}>
                    {countdown(msLeft)}
                  </p>
                </div>
                <p className="mb-2 text-sm text-muted">Ends at <b className="text-ink">{hhmm(b.end_time!)}</b></p>
              </div>
              <div className="mt-6">
                <HourBar start={b.start_time} end={b.end_time} now={now} hours={totalHours} booked={b.hours} big />
                <div className="mt-2 flex justify-between gap-3 text-xs text-muted">
                  <span>Started {b.start_time && hhmm(b.start_time)}</span>
                  <span>One bar per paid hour</span>
                  <span>{hhmm(b.end_time!)}</span>
                </div>
              </div>
              <div className="mt-7 flex flex-wrap gap-3">
                <a href={b.notebook_url!} target="_blank" rel="noopener noreferrer" className="btn-accent">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
                  Open notebook
                </a>
                <button onClick={() => copyLink(b.notebook_url!)} className="btn-secondary">
                  {copied ? "Link copied" : "Copy link"}
                </button>
                <button disabled={busy || msLeft < 60_000} onClick={extend} className="btn-secondary">
                  Add 1 hour{free ? "" : ` · ${rupees(b.price_per_hour_paise)}`}
                </button>
              </div>
              <p className="mt-5 flex items-center gap-2 text-[13px] text-muted">
                <LockIcon />Anyone with the link can use your notebook, so keep it to yourself.
              </p>
            </div>
          )}

          {b.status === "ended" && (
            <div className="card p-7">
              <p className="font-display text-xl font-semibold">Session ended{b.end_time ? ` at ${hhmm(b.end_time)}` : ""}</p>
              <p className="mt-2 leading-relaxed text-muted">
                {b.failure_reason ?? "Your /workspace folder was saved when the time ran out."}
              </p>
              <div className="mt-6">
                <HourBar start={b.start_time} end={b.end_time} now={now} hours={totalHours} booked={b.hours} />
              </div>
              <RefundInfo b={b} free={free} />
              <div className="mt-6 flex flex-wrap gap-3">
                <button disabled={busy} onClick={download} className="btn-accent"><DownloadIcon />Download my files</button>
                <Link href="/gpus" className="btn-secondary">Book again</Link>
              </div>
            </div>
          )}

          {(b.status === "failed" || b.status === "refunded") && (
            <div className="card p-7">
              <p className="font-display text-xl font-semibold">This rental stopped early</p>
              <p className="mt-2 leading-relaxed text-muted">
                {b.failure_reason ?? "The machine stopped and no other free GPU matched yours."}{" "}
                You only pay for the time you used.
              </p>
              <RefundInfo b={b} free={free} />
              <div className="mt-6 flex flex-wrap gap-3">
                {b.start_time && (
                  <button disabled={busy} onClick={download} className="btn-secondary"><DownloadIcon />Download my files</button>
                )}
                <Link href="/gpus" className="btn-accent">Pick another GPU</Link>
              </div>
            </div>
          )}

          {b.status === "expired" && (
            <div className="card p-7">
              <p className="font-display text-xl font-semibold">Not paid in time, so this booking was cancelled</p>
              <p className="mt-2 text-muted">Nothing was charged.</p>
              <Link href="/gpus" className="btn-accent mt-6">Pick a GPU again</Link>
            </div>
          )}

          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </div>

        {/* Side column: the facts about this rental */}
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <div className="card px-5.5 pt-5.5 pb-2.5">
            <h2 className="mb-3 text-[17px] font-semibold">This rental</h2>
            <Fact label="GPU" value={`${b.gpu.model} · ${b.gpu.vram_gb} GB`} />
            <Fact label="Time booked" value={b.extra_hours ? `${b.hours} h + ${b.extra_hours} h added` : `${b.hours} ${b.hours === 1 ? "hour" : "hours"}`} />
            <Fact label="Price" value={free ? "Free while testing" : `${rupees(b.price_per_hour_paise)} per hour`} />
            <Fact label="Paid" value={free ? "₹0" : rupees(b.total_paid_paise)} strong />
          </div>
          <div className="card p-5.5">
            <div className="flex items-center gap-2.5">
              <span className="text-accent"><FolderIcon /></span>
              <h2 className="text-[17px] font-semibold">Your files</h2>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">
              Keep your work in <span className="font-mono text-ink">/workspace</span>. It&apos;s saved when your
              time ends, and it moves with you if we switch you to another GPU.
            </p>
          </div>
          <div className="card p-5.5">
            <h2 className="text-[17px] font-semibold">If something goes wrong</h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">
              If the machine goes offline we move you to another GPU and add back the lost minutes. If none is
              free, you get a refund for the time you didn&apos;t use.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Fact({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-t border-line py-2.5 text-sm">
      <span className="text-muted">{label}</span>
      <span className={`text-right ${strong ? "font-display font-semibold" : ""}`}>{value}</span>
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
    <ol className="grid grid-cols-4 gap-2" aria-label="Rental progress">
      {steps.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined}>
          <div className={`h-1 rounded-full ${i <= at ? "bg-accent" : "bg-line"}`} />
          <p className={`mt-2 text-[13px] ${i === at ? "font-semibold text-ink" : "text-muted"}`}>{s}</p>
        </li>
      ))}
    </ol>
  );
}

// Refund amount, plus three small steps: started, sent to UPI, shows in the bank
function RefundInfo({ b, free }: { b: Booking; free: boolean }) {
  if (b.refund_due_paise === 0) return null;
  if (free) {
    return <p className="mt-5 rounded-xl bg-paper px-4 py-3 text-sm text-muted">Nothing was charged while we&apos;re testing, so there&apos;s nothing to refund.</p>;
  }
  const done = b.refunded_paise >= b.refund_due_paise;
  const steps: [string, boolean][] = [
    ["Refund started", true],
    ["Sent to your UPI", done],
    ["Shows in your bank in 5–7 days", false],
  ];
  return (
    <div className="mt-5 rounded-2xl border border-line bg-paper p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="text-sm text-muted">{done ? "Refunded for unused time" : "Refund for unused time"}</span>
        <span className="font-display text-3xl font-bold text-sky-300">{rupees(b.refund_due_paise)}</span>
      </div>
      <ol className="mt-4 grid grid-cols-3 gap-2 text-[13px]">
        {steps.map(([label, on]) => (
          <li key={label}>
            <div className={`h-1 rounded-full ${on ? "bg-sky-300" : "bg-line"}`} />
            <p className={`mt-2 ${on ? "" : "text-muted"}`}>{label}</p>
          </li>
        ))}
      </ol>
      {!done && <p className="mt-3 text-xs text-muted">Nothing for you to do.</p>}
    </div>
  );
}

function ClockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mt-0.5 shrink-0">
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}
function FolderIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    </svg>
  );
}
