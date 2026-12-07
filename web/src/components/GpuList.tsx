"use client";
// Home page: all GPUs with their state, an hours picker and a "Book & pay" button.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, Booking, Checkout, Gpu } from "@/lib/api";
import { pay } from "@/lib/checkout";
import { hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

const HOUR_CHOICES = [1, 2, 4];

export function GpuList() {
  const [gpus, setGpus] = useState<Gpu[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<{ gpus: Gpu[] }>("/gpus")
      .then((d) => { setGpus(d.gpus); setError(""); })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000); // refresh every 10 s
    return () => clearInterval(t);
  }, [load]);

  if (error) return <p className="text-red-600">Could not load GPUs: {error}</p>;
  if (!gpus) return <p className="text-slate-500">Loading GPUs…</p>;
  if (gpus.length === 0) return <p className="text-slate-500">No GPUs listed yet.</p>;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {gpus.map((g) => <GpuCard key={g.id} gpu={g} onChange={load} />)}
    </div>
  );
}

function StateBadge({ gpu }: { gpu: Gpu }) {
  const styles: Record<string, string> = {
    available: "bg-green-100 text-green-800",
    booked: "bg-amber-100 text-amber-800",
    reserved: "bg-amber-100 text-amber-800",
    offline: "bg-slate-200 text-slate-600",
  };
  const label =
    gpu.state === "available" ? "Available"
    : gpu.state === "booked" && gpu.booked_until ? `Booked until ${hhmm(gpu.booked_until)}`
    : gpu.state === "reserved" ? "Being booked"
    : "Offline";
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[gpu.state]}`}>{label}</span>;
}

function GpuCard({ gpu, onChange }: { gpu: Gpu; onChange: () => void }) {
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { session } = useAuth();
  const router = useRouter();
  const total = gpu.price_per_hour_paise * hours;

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
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-semibold">{gpu.model}</h2>
          <p className="text-sm text-slate-500">{gpu.vram_gb} GB VRAM · {rupees(gpu.price_per_hour_paise)}/hour</p>
        </div>
        <StateBadge gpu={gpu} />
      </div>

      {gpu.state === "available" && (
        <div className="mt-4">
          <div className="flex gap-2">
            {HOUR_CHOICES.map((h) => (
              <button
                key={h}
                onClick={() => setHours(h)}
                className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                  h === hours ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 hover:border-slate-500"
                }`}
              >
                {h} hr{h > 1 ? "s" : ""}
              </button>
            ))}
          </div>
          <button
            onClick={book}
            disabled={busy}
            className="mt-3 w-full rounded-md bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "Please wait…" : `Book & pay ${rupees(total)}`}
          </button>
          <p className="mt-2 text-xs text-slate-500">
            {hours} × {rupees(gpu.price_per_hour_paise)}. Your time starts when the notebook is ready.
          </p>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
