"use client";
// Admin: approve / disable hosts, see reliability, record weekly UPI payouts.
import { useCallback, useEffect, useState } from "react";
import { AdminBooking, AdminHost, api, BookingStatus, Owed } from "@/lib/api";
import { ago, hhmm, rupees } from "@/lib/format";
import { BookingStatusTag } from "./MyBookings";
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
      <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
      {error && <p className="text-sm text-danger">{error}</p>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Hosts</h2>
        <div className="overflow-x-auto card">
          <table className="w-full text-sm">
            <thead className="bg-paper text-left text-muted">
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
                  <tr key={h.id} className="border-t border-line align-top">
                    <td className="px-3 py-2">
                      <b>{h.name}</b>
                      <div className="text-xs text-muted">{h.mode ?? "-"} · seen {ago(h.last_seen)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <b className="text-accent">{h.owner_name ?? "(no name)"}</b>
                      <div className="text-xs text-muted">{h.owner_email ?? "(platform)"} · UPI {h.upi_id ?? "-"}</div>
                    </td>
                    <td className="px-3 py-2">
                      {g ? `${g.model} ${g.vram_gb} GB · ${rupees(g.price_per_hour_paise)}/h` : "not connected yet"}
                    </td>
                    <td className="px-3 py-2">
                      {h.status}
                      {!h.approved && <span className="ml-1 font-medium text-warn">· needs approval</span>}
                      {!h.accepting && <span className="ml-1 text-muted">· paused</span>}
                    </td>
                    <td className={`px-3 py-2 ${badRate ? "font-semibold text-danger" : ""}`}>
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
                          className="btn-secondary py-1 text-xs text-danger"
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

      <AdminBookings />

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Payouts owed</h2>
          <label className="ml-auto text-sm">
            Rentals settled up to{" "}
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)}
                   className="input w-auto py-1" />
          </label>
        </div>
        {owed.length === 0 ? (
          <p className="text-muted">Nothing owed.</p>
        ) : (
          owed.map((o) => <PayoutRow key={o.id} o={o} until={until} onPaid={load} onError={setError} />)
        )}
        <p className="text-xs text-muted">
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
    <div className="flex flex-wrap items-center gap-3 card p-4 text-sm">
      <span className="font-medium">{o.name}</span>
      <span className="font-semibold text-accent">{o.owner_name ?? "(no name)"}</span>
      <span className="text-muted">{o.owner_email ?? "(platform)"} · UPI {o.upi_id ?? "not set"}</span>
      <span>{o.bookings} rentals</span>
      <span className="text-base font-semibold">{rupees(o.owed_paise)}</span>
      <input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="UTR / reference"
             className="ml-auto input w-auto py-1" />
      <button disabled={!utr.trim()} onClick={record} className="btn-primary py-1">Record payout</button>
    </div>
  );
}

const STATUS_FILTERS: (BookingStatus | "")[] = ["", "running", "starting", "pending_payment", "ended", "failed", "refunded", "expired"];

// All bookings, newest first: for answering "I paid but…" quickly.
function AdminBookings() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<BookingStatus | "">("");
  const [rows, setRows] = useState<AdminBooking[] | null>(null);
  const [error, setError] = useState("");

  const search = useCallback(() => {
    const params = new URLSearchParams({ q: q.trim(), status });
    api<{ bookings: AdminBooking[] }>(`/admin/bookings?${params}`)
      .then((d) => { setRows(d.bookings); setError(""); }, (e) => setError(e.message));
  }, [q, status]);

  // Search again shortly after typing stops, and whenever the status filter changes
  useEffect(() => {
    const t = setTimeout(search, 300);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Bookings</h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Renter email or booking id"
               className="input ml-auto w-64 py-1.5" />
        <select value={status} onChange={(e) => setStatus(e.target.value as BookingStatus | "")}
                className="input w-auto py-1.5">
          {STATUS_FILTERS.map((s) => <option key={s} value={s}>{s === "" ? "All statuses" : s.replace("_", " ")}</option>)}
        </select>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper text-left text-muted">
            <tr>
              <th className="px-3 py-2">When</th><th className="px-3 py-2">Renter</th>
              <th className="px-3 py-2">GPU · machine</th><th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Paid</th><th className="px-3 py-2">Refund</th>
            </tr>
          </thead>
          <tbody>
            {rows === null ? (
              <tr><td colSpan={6} className="px-3 py-4 text-muted">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-4 text-muted">No bookings match.</td></tr>
            ) : rows.map((b) => (
              <tr key={b.id} className="border-t border-line align-top">
                <td className="px-3 py-2 whitespace-nowrap">
                  {new Date(b.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}{" "}
                  {hhmm(b.created_at)}
                  <div className="font-mono text-xs text-muted" title={b.id}>{b.id.slice(0, 8)}</div>
                </td>
                <td className="px-3 py-2">{b.renter_email}</td>
                <td className="px-3 py-2">
                  {b.model}
                  <div className="text-xs text-muted">{b.machine} · {b.hours} h</div>
                </td>
                <td className="px-3 py-2">
                  <BookingStatusTag status={b.status} />
                  {b.failure_reason && <div className="mt-1 max-w-56 text-xs text-muted">{b.failure_reason}</div>}
                </td>
                <td className="px-3 py-2 font-mono">{rupees(b.total_paid_paise)}</td>
                <td className="px-3 py-2 font-mono">
                  {b.refund_due_paise === 0 ? "—"
                    : b.refunded_paise >= b.refund_due_paise ? rupees(b.refunded_paise)
                    : <span className="text-warn">{rupees(b.refund_due_paise)} due</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
