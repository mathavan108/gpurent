"use client";
// "Find a GPU": filter chips, GPU cards on the left (click to pick one),
// and a "Your booking" panel on the right with the hours picker, total and Start button.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError, Booking, Checkout, Gpu } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

const HOUR_CHOICES = [1, 2, 4];

type Filter = "all" | "free" | "8" | "12";
const FILTERS: { key: Filter; label: string; keep: (g: Gpu) => boolean }[] = [
  { key: "all", label: "All", keep: () => true },
  { key: "free", label: "Free now", keep: (g) => g.state === "available" },
  { key: "8", label: "8 GB+", keep: (g) => g.vram_gb >= 8 },
  { key: "12", label: "12 GB+", keep: (g) => g.vram_gb >= 12 },
];

// What a student can do with this much GPU memory, in plain words
function goodFor(vram: number): string {
  if (vram >= 16) return "Bigger image models and fine-tuning";
  if (vram >= 12) return "Stable Diffusion, PyTorch training, 7B LLMs (4-bit)";
  if (vram >= 8) return "Image models and mid-size training";
  if (vram >= 6) return "Coursework and classic ML on GPU";
  return "Learning PyTorch and small CNNs";
}

export function GpuList() {
  const [gpus, setGpus] = useState<Gpu[] | null>(null);
  const [free, setFree] = useState(false); // testing phase: no payment step
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ gpus: Gpu[]; payments?: string }>("/gpus")
      .then((d) => { setGpus(d.gpus); setFree(d.payments === "free"); setError(""); })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000); // refresh every 10 s
    return () => clearInterval(t);
  }, [load]);

  const header = (
    <div className="enter mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        <h1 className="text-4xl font-bold tracking-[-0.04em]">Find a GPU</h1>
        <p className="mt-1.5 text-muted">Pick a card, choose your hours, start.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
                  className={`chip ${filter === f.key ? "chip-on" : ""}`}>
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (error && !gpus) {
    return (
      <>{header}
        <div className="card p-6 text-sm">
          <p className="font-medium">Can&apos;t reach the server right now.</p>
          <p className="mt-1 text-muted">It may be waking up (that takes up to a minute on our free plan). This page retries by itself.</p>
        </div>
      </>
    );
  }
  if (!gpus) return <GpuListSkeleton />;

  // Free GPUs first, then booked ones, offline last; cheaper first
  const order = { available: 0, reserved: 1, booked: 2, offline: 3 };
  const sorted = [...gpus].sort((a, b) => order[a.state] - order[b.state] || a.price_per_hour_paise - b.price_per_hour_paise);
  const shown = sorted.filter(FILTERS.find((f) => f.key === filter)!.keep);
  // The picked GPU, or else the first free one
  const selected = gpus.find((g) => g.id === picked && g.state === "available") ?? sorted.find((g) => g.state === "available") ?? null;

  return (
    <>
      {header}
      <div className="flex flex-wrap items-start gap-7">
        <div className="min-w-0 flex-[999_1_520px]">
          {shown.length === 0 ? (
            <div className="card p-6 text-sm">
              {gpus.length === 0 ? (
                <>
                  <p className="font-medium">No GPUs online at the moment.</p>
                  <p className="mt-1 text-muted">
                    Our hosts are students too, so machines come and go. This list updates on its own — or{" "}
                    <Link href="/host" className="text-ink underline underline-offset-2 hover:text-accent">add your own GPU</Link>.
                  </p>
                </>
              ) : (
                <p className="text-muted">No GPUs match this filter. Try <button onClick={() => setFilter("all")} className="text-ink underline underline-offset-2 hover:text-accent">All</button>.</p>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {shown.map((g) => (
                <GpuCard key={g.id} gpu={g} selected={selected?.id === g.id} onPick={() => setPicked(g.id)} />
              ))}
            </div>
          )}
          <p className="mt-5 text-xs text-muted">
            GPUs belong to community hosts. Don&apos;t upload passwords, keys or private data to a notebook.
          </p>
        </div>

        <BookingPanel gpu={selected} free={free} onChange={load} />
      </div>
    </>
  );
}

export function GpuListSkeleton() {
  return (
    <div className="flex flex-wrap items-start gap-7 pt-24">
      <div className="grid min-w-0 flex-[999_1_520px] gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card h-52 animate-pulse p-5">
            <div className="h-5 w-32 rounded bg-line" />
            <div className="mt-6 h-2 rounded bg-line/70" />
            <div className="mt-6 h-4 w-40 rounded bg-line/60" />
          </div>
        ))}
      </div>
      <div className="card h-80 flex-[1_1_300px] animate-pulse lg:max-w-sm" />
    </div>
  );
}

function StateTag({ gpu }: { gpu: Gpu }) {
  if (gpu.state === "available") return <span className="tag border-go/30 bg-go/10 text-go"><span className="dot" />Free now</span>;
  if (gpu.state === "booked") {
    return (
      <span className="tag border-line-strong text-muted">
        <span className="dot" />{gpu.booked_until ? `Free at ${hhmm(gpu.booked_until)}` : "In use"}
      </span>
    );
  }
  if (gpu.state === "reserved") return <span className="tag border-warn/30 bg-warn/10 text-warn"><span className="dot" />Being booked</span>;
  return <span className="tag border-line text-muted"><span className="dot" />Offline</span>;
}

function GpuCard({ gpu, selected, onPick }: { gpu: Gpu; selected: boolean; onPick: () => void }) {
  const free = gpu.state === "available";
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={!free}
      aria-pressed={selected}
      className={`card group text-left p-5 transition duration-300 ${
        selected ? "border-accent shadow-[0_0_0_1px_var(--color-accent),0_24px_50px_-30px_var(--color-accent)]" : ""
      } ${free ? "cursor-pointer hover:-translate-y-1.5 hover:border-line-strong" : "cursor-default opacity-55"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold">{gpu.model}</h3>
        <StateTag gpu={gpu} />
      </div>
      <div className="mt-5 flex justify-between font-mono text-xs text-muted">
        <span>VRAM</span><span className="text-ink">{gpu.vram_gb} GB</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.round((gpu.vram_gb / 24) * 100))}%` }} />
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted">{goodFor(gpu.vram_gb)}</p>
      <div className="mt-4 flex items-baseline justify-between">
        <p className="text-sm text-muted">
          <span className="font-display text-xl font-bold text-ink">{rupees(gpu.price_per_hour_paise)}</span> /hour
        </p>
        <p className="text-xs text-muted">by {gpu.host_name}</p>
      </div>
    </button>
  );
}

function BookingPanel({ gpu, free: noPayment, onChange }: { gpu: Gpu | null; free: boolean; onChange: () => void }) {
  const [hours, setHours] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { session } = useAuth();
  const router = useRouter();

  async function book() {
    if (!gpu) return;
    if (!session) return router.push("/login?next=/gpus");
    setBusy(true);
    setError("");
    try {
      const { booking, checkout } = await api<{ booking: Booking; checkout: Checkout }>(
        "/bookings", { method: "POST", body: { gpu_id: gpu.id, hours } },
      );
      await pay(checkout, session.user.email ?? "");
      // Paid or not, the booking page shows what happens next (and a Pay button if unpaid)
      router.push(`/bookings/${booking.id}`);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong");
      onChange();
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="card enter min-w-0 flex-[1_1_300px] p-6 lg:sticky lg:top-24 lg:max-w-sm">
      <p className="text-sm text-muted">Your booking</p>
      {!gpu ? (
        <p className="mt-3 text-sm text-muted">No GPU is free right now. This page refreshes by itself, so keep it open.</p>
      ) : (
        <>
          <p className="mt-1.5 font-display text-2xl font-semibold">{gpu.model}</p>
          <p className="mt-0.5 font-mono text-xs text-muted">{gpu.vram_gb} GB VRAM · {rupees(gpu.price_per_hour_paise)}/h</p>

          <p className="mt-6 mb-2 text-sm text-muted">How long?</p>
          <div className="flex gap-0.5 rounded-full border border-line bg-paper p-1" role="radiogroup" aria-label="Hours">
            {HOUR_CHOICES.map((h) => (
              <button key={h} role="radio" aria-checked={h === hours} onClick={() => setHours(h)}
                      className={`flex-1 rounded-full py-2 text-sm transition ${h === hours ? "bg-line text-ink" : "text-muted hover:text-ink"}`}>
                {h} h
              </button>
            ))}
          </div>

          <div className="mt-6 flex justify-between text-sm text-muted">
            <span>{hours} h × {rupees(gpu.price_per_hour_paise)}</span><span>{noPayment ? "free while testing" : "UPI"}</span>
          </div>
          <div className="mt-2 mb-5 flex items-baseline justify-between border-t border-line pt-4">
            <span className="font-semibold">Total</span>
            <span className="font-display text-3xl font-bold text-accent">
              {noPayment ? "₹0" : rupees(gpu.price_per_hour_paise * hours)}
            </span>
          </div>
          <button onClick={book} disabled={busy} className="btn-accent w-full py-3.5 text-[15px]">
            {busy ? (noPayment ? "Starting…" : "Opening payment…") : "Start my notebook →"}
          </button>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            Your clock starts when the notebook is ready. If the machine fails, unused time is refunded.
          </p>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        </>
      )}
    </aside>
  );
}
