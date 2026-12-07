"use client";
// Home page: all GPUs with their state, an hours picker and a "Book & pay" button.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError, Booking, Checkout, Gpu } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

const HOUR_CHOICES = [1, 2, 4];

export function GpuList() {
  const [gpus, setGpus] = useState<Gpu[] | null>(null);
  const [free, setFree] = useState(false); // testing phase: no payment step
  const [error, setError] = useState("");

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

  if (error && !gpus) {
    return (
      <div className="card p-6 text-sm">
        <p className="font-medium">Can&apos;t reach the server right now.</p>
        <p className="mt-1 text-muted">
          It may be waking up (that takes up to a minute on our free plan). This page retries by itself.
        </p>
      </div>
    );
  }
  if (!gpus) return <GpuListSkeleton />;
  if (gpus.length === 0) {
    return (
      <div className="card p-6 text-sm">
        <p className="font-medium">No GPUs online at the moment.</p>
        <p className="mt-1 text-muted">
          Our hosts are students too, so machines come and go. This list updates on its own — or{" "}
          <Link href="/host" className="text-ink underline underline-offset-2">add your own GPU</Link>.
        </p>
      </div>
    );
  }

  // Free GPUs first, then booked ones, offline last
  const order = { available: 0, reserved: 1, booked: 2, offline: 3 };
  const sorted = [...gpus].sort((a, b) => order[a.state] - order[b.state] || a.price_per_hour_paise - b.price_per_hour_paise);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {sorted.map((g) => <GpuCard key={g.id} gpu={g} free={free} onChange={load} />)}
    </div>
  );
}

export function GpuListSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1].map((i) => (
        <div key={i} className="card h-56 animate-pulse p-5">
          <div className="h-5 w-32 rounded bg-line" />
          <div className="mt-3 h-4 w-24 rounded bg-line/70" />
          <div className="mt-10 h-9 rounded bg-line/60" />
        </div>
      ))}
    </div>
  );
}

function StateTag({ gpu }: { gpu: Gpu }) {
  if (gpu.state === "available") return <span className="tag border-go/30 bg-go/5 text-go"><span className="dot" />Free now</span>;
  if (gpu.state === "booked") {
    return (
      <span className="tag border-warn/30 bg-warn/5 text-warn">
        <span className="dot" />{gpu.booked_until ? `In use till ${hhmm(gpu.booked_until)}` : "In use"}
      </span>
    );
  }
  if (gpu.state === "reserved") return <span className="tag border-warn/30 bg-warn/5 text-warn"><span className="dot" />Being booked</span>;
  return <span className="tag border-line text-muted"><span className="dot" />Offline</span>;
}

function GpuCard({ gpu, free: noPayment, onChange }: { gpu: Gpu; free: boolean; onChange: () => void }) {
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { session } = useAuth();
  const router = useRouter();
  const total = gpu.price_per_hour_paise * hours;
  const free = gpu.state === "available";

  async function book() {
    if (!session) return router.push("/login?next=/");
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
    <div className={`card flex flex-col p-5 ${free ? "" : "opacity-75"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold tracking-tight">{gpu.model}</h3>
          <p className="mt-0.5 font-mono text-xs text-muted">{gpu.vram_gb} GB VRAM · CUDA</p>
        </div>
        <StateTag gpu={gpu} />
      </div>

      <p className="mt-5 font-mono">
        <span className="text-2xl font-semibold">{rupees(gpu.price_per_hour_paise)}</span>
        <span className="text-sm text-muted"> / hour</span>
      </p>
      <p className="text-xs text-muted">hosted by {gpu.host_name}</p>

      {free && (
        <div className="mt-auto pt-5">
          <div className="grid grid-cols-3 rounded-md border border-line p-0.5" role="radiogroup" aria-label="Hours">
            {HOUR_CHOICES.map((h) => (
              <button
                key={h}
                role="radio"
                aria-checked={h === hours}
                onClick={() => setHours(h)}
                className={`rounded-[5px] py-1.5 text-sm ${h === hours ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
              >
                {h} h
              </button>
            ))}
          </div>
          <button onClick={book} disabled={busy} className="btn-accent mt-2 w-full py-2.5">
            {busy ? (noPayment ? "Starting…" : "Opening payment…")
              : noPayment ? `Start ${hours} h · free while testing` : `Book ${hours} h · ${rupees(total)}`}
          </button>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
