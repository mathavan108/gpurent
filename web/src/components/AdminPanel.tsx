"use client";
// Admin: approve / disable hosts, see reliability, record weekly UPI payouts.
import { useCallback, useEffect, useState } from "react";
import { AdminHost, api, Owed } from "@/lib/api";
import { ago, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

export function AdminPanel() {
  const { me, loading } = useAuth();
  const [hosts, setHosts] = useState<AdminHost[] | null>(null);
  const [owed, setOwed] = useState<Owed[]>([]);
  const [until, setUntil] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const fail = (e: Error) => setError(e.message);
    api<{ hosts: AdminHost[] }>("/admin/hosts").then((d) => setHosts(d.hosts), fail);
    api<{ owed: Owed[] }>(`/admin/payouts?until=${until}`).then((d) => setOwed(d.owed), fail);
  }, [until]);

  useEffect(() => {
    if (me?.is_admin) load();
  }, [me, load]);

  if (loading) return null;
  if (!me?.is_admin) return <p>Admins only.</p>;

  async function act(path: string, body?: unknown) {
    setError("");
    try {
      await api(path, { method: "POST", body });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Admin</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Hosts</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-3 py-2">Machine</th><th className="px-3 py-2">Owner</th>
                <th className="px-3 py-2">GPU</th><th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Host failures (30 d)</th><th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {(hosts ?? []).map((h) => {
                const g = h.gpus?.[0];
                const badRate = h.bookings_30d > 0 && h.host_failures_30d / h.bookings_30d > 0.1;
                return (
                  <tr key={h.id} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2">
                      <b>{h.name}</b>
                      <div className="text-xs text-slate-500">{h.mode ?? "-"} · seen {ago(h.last_seen)}</div>
                    </td>
                    <td className="px-3 py-2">
                      {h.owner_email ?? "(platform)"}
                      <div className="text-xs text-slate-500">UPI {h.upi_id ?? "-"}</div>
                    </td>
                    <td className="px-3 py-2">
                      {g ? `${g.model} ${g.vram_gb} GB · ${rupees(g.price_per_hour_paise)}/h` : "not connected yet"}
                    </td>
                    <td className="px-3 py-2">
                      {h.status}
                      {!h.approved && <span className="ml-1 font-medium text-amber-700">· needs approval</span>}
                      {!h.accepting && <span className="ml-1 text-slate-500">· paused</span>}
                    </td>
                    <td className={`px-3 py-2 ${badRate ? "font-semibold text-red-700" : ""}`}>
                      {h.host_failures_30d} of {h.bookings_30d}
                    </td>
                    <td className="space-x-2 whitespace-nowrap px-3 py-2">
                      {!h.approved && (
                        <button onClick={() => act(`/admin/hosts/${h.id}/approve`)} className="btn-primary py-1 text-xs">
                          Approve
                        </button>
                      )}
                      {h.status === "disabled" ? (
                        <button onClick={() => act(`/admin/hosts/${h.id}/enable`)} className="btn-secondary py-1 text-xs">
                          Enable
                        </button>
                      ) : (
                        <button
                          onClick={() => window.confirm(`Disable ${h.name}? Its agent is refused and running rentals get moved or refunded.`)
                            && act(`/admin/hosts/${h.id}/disable`)}
                          className="btn-secondary py-1 text-xs text-red-700"
                        >
                          Disable
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="text-lg font-semibold">Payouts owed</h2>
          <label className="ml-auto text-sm">
            Rentals settled up to{" "}
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)}
                   className="rounded border border-slate-300 px-2 py-1" />
          </label>
        </div>
        {owed.length === 0 ? (
          <p className="text-slate-500">Nothing owed.</p>
        ) : (
          owed.map((o) => <PayoutRow key={o.id} o={o} until={until} onPaid={load} onError={setError} />)
        )}
        <p className="text-xs text-slate-500">
          Send the amount with your UPI app first, then enter the UTR / reference number and click Record.
        </p>
      </section>
    </div>
  );
}

function PayoutRow({ o, until, onPaid, onError }: {
  o: Owed; until: string; onPaid: () => void; onError: (m: string) => void;
}) {
  const [utr, setUtr] = useState("");
  async function record() {
    try {
      await api("/admin/payouts", { method: "POST", body: { host_id: o.id, until, upi_reference: utr } });
      setUtr("");
      onPaid();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not record payout");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <span className="font-medium">{o.name}</span>
      <span className="text-slate-500">{o.owner_email ?? "(platform)"} · UPI {o.upi_id ?? "not set"}</span>
      <span>{o.bookings} rentals</span>
      <span className="text-base font-semibold">{rupees(o.owed_paise)}</span>
      <input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="UTR / reference"
             className="ml-auto rounded border border-slate-300 px-2 py-1" />
      <button disabled={!utr.trim()} onClick={record} className="btn-primary py-1">Record payout</button>
    </div>
  );
}
