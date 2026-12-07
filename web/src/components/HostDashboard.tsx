"use client";
// "Rent out your GPU": add machines, see their status, set prices, pause, see earnings.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, API_URL, Earnings, HostConfig, Machine, MachineGpu } from "@/lib/api";
import { ago, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

export function HostDashboard() {
  const { session, loading } = useAuth();
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [config, setConfig] = useState<HostConfig | null>(null);
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const fail = (e: Error) => setError(e.message);
    api<{ machines: Machine[] }>("/host/machines").then((d) => setMachines(d.machines), fail);
    api<Earnings>("/host/earnings").then(setEarnings, fail);
  }, []);

  useEffect(() => {
    api<HostConfig>("/host/config").then(setConfig, () => {});
  }, []);

  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 15_000); // status changes when the agent connects
    return () => clearInterval(t);
  }, [session, load]);

  if (loading) return null;
  const share = config?.host_share_percent ?? 65;

  return (
    <div className="space-y-10">
      <section className="grid gap-8 md:grid-cols-[1.3fr_1fr]">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Rent out your GPU</h1>
          <p className="mt-3 text-muted">
            Your gaming laptop or PC earns money while you&apos;re not using it. Students rent it by the
            hour for a Jupyter notebook, and you keep <b className="text-ink">{share}%</b> of every booking,
            paid to your UPI ID every week.
          </p>
          {!session && (
            <Link href="/login?next=/host" className="btn-primary mt-6">Log in to add your machine</Link>
          )}
        </div>
        <dl className="card divide-y divide-line text-sm">
          <div className="px-4 py-3">
            <dt className="font-medium">What you need</dt>
            <dd className="text-muted">An NVIDIA GPU (GTX 16xx / RTX), Windows or Ubuntu, and a steady internet connection.</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="font-medium">Your files stay yours</dt>
            <dd className="text-muted">Renters run inside a locked-down container with no access to your disk.</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="font-medium">Stay online</dt>
            <dd className="text-muted">If your machine drops mid-rental, the renter is moved or refunded and that time isn&apos;t paid.</dd>
          </div>
        </dl>
      </section>

      {session && (
        <>
          {error && <p className="text-sm text-red-700">{error}</p>}
          {earnings && <EarningsSummary e={earnings} />}

          {newKey && <KeyPanel name={newKey.name} secret={newKey.key} onClose={() => setNewKey(null)} />}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Your machines</h2>
            {machines === null ? (
              <p className="text-muted">Loading…</p>
            ) : machines.length === 0 ? (
              <p className="text-muted">No machines yet. Add one below.</p>
            ) : (
              machines.map((m) => (
                <MachineCard key={m.id} m={m} config={config} onChange={load}
                             onNewKey={(key) => setNewKey({ name: m.name, key })} />
              ))
            )}
          </section>

          <AddMachine config={config} onAdded={(name, key) => { setNewKey({ name, key }); load(); }} />

          {earnings && <RecentRentals e={earnings} />}
        </>
      )}
    </div>
  );
}

function EarningsSummary({ e }: { e: Earnings }) {
  const tiles = [
    ["Earned (total)", e.totals.earned_paise],
    ["Paid out to you", e.totals.paid_out_paise],
    ["Next payout", e.totals.owed_paise],
  ] as const;
  return (
    <section className="grid gap-3 sm:grid-cols-3">
      {tiles.map(([label, paise]) => (
        <div key={label} className="card p-4">
          <p className="label">{label}</p>
          <p className="font-mono text-2xl font-semibold">{rupees(paise)}</p>
        </div>
      ))}
    </section>
  );
}

function StatusBadge({ m }: { m: Machine }) {
  const [label, style] =
    m.status === "disabled" ? ["Disabled by admin", "border-red-200 bg-red-50 text-red-700"]
    : !m.approved ? [m.status === "online" ? "Online · waiting for approval" : "Waiting for approval", "border-warn/30 bg-warn/5 text-warn"]
    : m.status !== "online" ? ["Offline", "border-line text-muted"]
    : !m.accepting ? ["Paused", "border-line text-muted"]
    : ["Online", "border-go/30 bg-go/5 text-go"];
  return <span className={`tag ${style}`}><span className="dot" />{label}</span>;
}

function MachineCard({ m, config, onChange, onNewKey }: {
  m: Machine; config: HostConfig | null; onChange: () => void; onNewKey: (key: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(m.name);
  const [upi, setUpi] = useState(m.upi_id ?? "");

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      await action();
      onChange();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const togglePause = () =>
    run(() => api(`/host/machines/${m.id}`, { method: "PATCH", body: { accepting: !m.accepting } }));
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(() => api(`/host/machines/${m.id}`, { method: "PATCH", body: { name, upi_id: upi } }));
    if (ok) setEditing(false);
  };
  const remove = () => {
    if (!window.confirm(`Remove “${m.name}”? It disappears from the site and its agent stops working. `
                        + "Your past rentals and payouts stay on record.")) return;
    run(() => api(`/host/machines/${m.id}`, { method: "DELETE" }));
  };
  const rotateKey = () => {
    if (!window.confirm("Make a new key? The old one stops working right away; you then paste the new install line on that machine.")) return;
    run(async () => {
      const { host_secret_key } = await api<{ host_secret_key: string }>(`/host/machines/${m.id}/new-key`, { method: "POST" });
      onNewKey(host_secret_key);
    });
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold">{m.name}</h3>
        <StatusBadge m={m} />
        <span className="text-xs text-muted">
          {m.mode ? `${m.mode} mode · ` : ""}last seen {ago(m.last_seen)}
        </span>
        <div className="ml-auto flex gap-2">
          {m.approved && m.status !== "disabled" && (
            <button disabled={busy} onClick={togglePause} className="btn-secondary text-sm">
              {m.accepting ? "Pause new rentals" : "Resume rentals"}
            </button>
          )}
          <button disabled={busy} onClick={() => setEditing(!editing)} className="btn-secondary text-sm">Edit</button>
          <button disabled={busy} onClick={rotateKey} className="btn-secondary text-sm">New key</button>
        </div>
      </div>

      {editing ? (
        <form onSubmit={saveEdit} className="mt-4 grid gap-3 rounded-md bg-paper p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="text-sm">
            <span className="label">Machine name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </label>
          <label className="text-sm">
            <span className="label">UPI ID for payouts</span>
            <input required value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis" className="input" />
          </label>
          <div className="flex gap-2">
            <button disabled={busy} className="btn-primary">Save</button>
            <button type="button" onClick={() => { setEditing(false); setName(m.name); setUpi(m.upi_id ?? ""); }}
                    className="btn-secondary">Cancel</button>
          </div>
          <button type="button" disabled={busy} onClick={remove}
                  className="justify-self-start text-sm text-red-700 hover:underline sm:col-span-3">
            Remove this machine…
          </button>
        </form>
      ) : (
        <p className="mt-1 text-sm text-muted">Payouts to UPI: <span className="font-mono">{m.upi_id ?? "not set"}</span></p>
      )}

      {m.gpus.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          Waiting for your agent to connect… Once it runs, your GPU appears here automatically.
        </p>
      ) : (
        m.gpus.map((g) => <GpuRow key={g.id} g={g} config={config} onChange={onChange} />)
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function GpuRow({ g, config, onChange }: { g: MachineGpu; config: HostConfig | null; onChange: () => void }) {
  const [price, setPrice] = useState(String(g.price_per_hour_paise / 100));
  const [msg, setMsg] = useState("");
  const rental =
    g.booking_status === "running" && g.end_time ? `Rented until ${hhmm(g.end_time)}`
    : g.booking_status ? "Rental starting"
    : "Idle";

  async function save() {
    setMsg("");
    try {
      await api(`/host/gpus/${g.id}`, { method: "PATCH", body: { price_rupees: Number(price) } });
      setMsg("Saved. New rentals use this price.");
      onChange();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save");
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-paper px-3 py-2 text-sm">
      <span className="font-medium">{g.model} · {g.vram_gb} GB</span>
      <span className="text-muted">{rental}</span>
      <label className="ml-auto flex items-center gap-1">
        ₹
        <input
          type="number" min={(config?.min_price_paise ?? 500) / 100} max={(config?.max_price_paise ?? 10000) / 100}
          step="1" value={price} onChange={(e) => setPrice(e.target.value)}
          className="input w-20 py-1 font-mono"
        />
        /hour
      </label>
      <button onClick={save} className="btn-secondary py-1 text-sm">Save price</button>
      {msg && <span className="w-full text-xs text-muted">{msg}</span>}
    </div>
  );
}

function AddMachine({ config, onAdded }: { config: HostConfig | null; onAdded: (name: string, key: string) => void }) {
  const [name, setName] = useState("");
  const [upi, setUpi] = useState("");
  const [price, setPrice] = useState("15");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const min = (config?.min_price_paise ?? 500) / 100;
  const max = (config?.max_price_paise ?? 10000) / 100;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ machine: { name: string }; host_secret_key: string }>("/host/machines", {
        method: "POST", body: { name, upi_id: upi, price_rupees: Number(price) },
      });
      onAdded(r.machine.name, r.host_secret_key);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add machine");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 card p-5">
      <h2 className="text-lg font-semibold tracking-tight">Add a machine</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Machine name
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="my-rtx3060"
                 className="input mt-1" />
        </label>
        <label className="text-sm">
          Your UPI ID (for payouts)
          <input required value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis"
                 className="input mt-1" />
        </label>
        <label className="text-sm">
          Price per hour (₹{min}–₹{max})
          <input required type="number" min={min} max={max} step="1" value={price}
                 onChange={(e) => setPrice(e.target.value)}
                 className="input mt-1" />
        </label>
      </div>
      <p className="text-xs text-muted">
        Name: lowercase letters, numbers and dashes. You keep {config?.host_share_percent ?? 65}% of the price.
      </p>
      <button disabled={busy} className="btn-primary">{busy ? "Adding…" : "Add machine & get agent key"}</button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </form>
  );
}

// One-line installers: the line already contains this machine's key, so the host only pastes it.
function installLines(name: string, secret: string) {
  const site = window.location.origin;
  const agentName = name.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return {
    windows: `$env:GPURENT_API='${API_URL}'; $env:GPURENT_KEY='${secret}'; $env:GPURENT_NAME='${agentName}'; irm ${site}/install-host.ps1 | iex`,
    linux: `curl -fsSL ${site}/install-host.sh | GPURENT_API='${API_URL}' GPURENT_KEY='${secret}' GPURENT_NAME='${agentName}' GPURENT_SITE='${site}' bash`,
  };
}

function KeyPanel({ name, secret, onClose }: { name: string; secret: string; onClose: () => void }) {
  const [os, setOs] = useState<"windows" | "linux">("windows");
  const [copied, setCopied] = useState(false);
  const line = installLines(name, secret)[os];
  const copy = () => navigator.clipboard.writeText(line).then(() => setCopied(true));
  return (
    <section className="card border-accent/50 p-5">
      <h2 className="text-lg font-semibold tracking-tight">Connect “{name}”: one line to paste</h2>
      <p className="mt-1 text-sm text-red-700">
        Copy it now: it contains this machine&apos;s secret key and is shown only once. Don&apos;t share it.
      </p>

      <div className="mt-3 flex gap-2 text-sm">
        {(["windows", "linux"] as const).map((o) => (
          <button key={o} onClick={() => { setOs(o); setCopied(false); }}
                  className={o === os ? "btn-primary" : "btn-secondary"}>
            {o === "windows" ? "Windows" : "Ubuntu Linux"}
          </button>
        ))}
      </div>

      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted">
        {os === "windows" ? (
          <>
            <li>Install the latest <a className="underline" href="https://www.nvidia.com/Download/index.aspx" target="_blank" rel="noreferrer">NVIDIA driver</a> and{" "}
              <a className="underline" href="https://www.docker.com/products/docker-desktop/" target="_blank" rel="noreferrer">Docker Desktop</a>{" "}
              (keep the WSL 2 option). Restart, open Docker Desktop once.</li>
            <li>Open <b>PowerShell</b> (Start menu → type PowerShell), paste this line and press Enter:</li>
          </>
        ) : (
          <>
            <li>Install the NVIDIA driver, Docker and the NVIDIA Container Toolkit (GPU host guide, steps 2–4).</li>
            <li>Paste this line into a terminal and press Enter:</li>
          </>
        )}
      </ol>
      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-ink p-3 font-mono text-xs text-paper">{line}</pre>
      <div className="mt-3 flex flex-wrap gap-3">
        <button onClick={copy} className="btn-primary">{copied ? "Copied ✓" : "Copy"}</button>
        <button onClick={onClose} className="btn-secondary">I saved it</button>
      </div>
      <p className="mt-3 text-sm text-muted">
        It checks the GPU, downloads everything (about 5 GB the first time) and starts the agent.
        Your GPU is detected automatically and shows <b>Online</b> here, then waits for our approval.
      </p>
    </section>
  );
}

function RecentRentals({ e }: { e: Earnings }) {
  if (e.recent.length === 0 && e.payouts.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Recent rentals</h2>
      <div className="overflow-x-auto card">
        <table className="w-full text-sm">
          <thead className="bg-paper text-left text-muted">
            <tr>
              <th className="px-3 py-2">Date</th><th className="px-3 py-2">Machine</th>
              <th className="px-3 py-2">Hours</th><th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Renter paid</th><th className="px-3 py-2">Refunded</th>
              <th className="px-3 py-2">You earn</th>
            </tr>
          </thead>
          <tbody>
            {e.recent.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="px-3 py-2">{new Date(r.created_at).toLocaleDateString()}</td>
                <td className="px-3 py-2">{r.machine}</td>
                <td className="px-3 py-2">{r.hours}</td>
                <td className="px-3 py-2">{r.status}</td>
                <td className="px-3 py-2">{rupees(r.total_paid_paise)}</td>
                <td className="px-3 py-2">{rupees(r.refunded_paise)}</td>
                <td className="px-3 py-2">
                  {r.host_share_paise === null ? "pending" : rupees(r.host_share_paise)}
                  {r.paid_out && <span className="ml-1 text-xs text-go">paid</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {e.payouts.length > 0 && (
        <>
          <h2 className="text-lg font-semibold tracking-tight">Payouts</h2>
          <ul className="divide-y divide-line card text-sm">
            {e.payouts.map((p) => (
              <li key={p.id} className="flex justify-between px-3 py-2">
                <span>{p.machine} · {p.period_start} to {p.period_end}</span>
                <span>{rupees(p.amount_paise)} · UTR {p.upi_reference}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
