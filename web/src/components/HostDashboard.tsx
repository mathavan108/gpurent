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
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold">Rent out your GPU</h1>
        <p className="mt-1 text-slate-600">
          Earn <b>{share}%</b> of every rental. Install our agent on your Ubuntu machine with an NVIDIA GPU;
          students rent it by the hour and get a Jupyter notebook. Payouts by UPI every week.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>Your machine runs renters&apos; code inside locked-down containers (no access to your files).</li>
          <li>Keep it online: if it goes offline during a rental, the renter is moved or refunded and you
            don&apos;t earn for the unused time.</li>
          <li>New machines are checked and approved by us before they appear to renters.</li>
        </ul>
      </section>

      {!session ? (
        <p>
          <Link href="/login?next=/host" className="btn-primary">Log in to add your machine</Link>
        </p>
      ) : (
        <>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {earnings && <EarningsSummary e={earnings} />}

          {newKey && <KeyPanel name={newKey.name} secret={newKey.key} onClose={() => setNewKey(null)} />}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your machines</h2>
            {machines === null ? (
              <p className="text-slate-500">Loading…</p>
            ) : machines.length === 0 ? (
              <p className="text-slate-500">No machines yet. Add one below.</p>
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
    <section className="grid grid-cols-3 gap-3">
      {tiles.map(([label, paise]) => (
        <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{label}</p>
          <p className="text-xl font-semibold">{rupees(paise)}</p>
        </div>
      ))}
    </section>
  );
}

function StatusBadge({ m }: { m: Machine }) {
  const [label, style] =
    m.status === "disabled" ? ["Disabled by admin", "bg-red-100 text-red-800"]
    : !m.approved ? ["Waiting for approval", "bg-amber-100 text-amber-800"]
    : m.status !== "online" ? ["Offline", "bg-slate-200 text-slate-700"]
    : !m.accepting ? ["Paused", "bg-slate-200 text-slate-700"]
    : ["Online", "bg-green-100 text-green-800"];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}

function MachineCard({ m, config, onChange, onNewKey }: {
  m: Machine; config: HostConfig | null; onChange: () => void; onNewKey: (key: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const togglePause = () =>
    run(() => api(`/host/machines/${m.id}`, { method: "PATCH", body: { accepting: !m.accepting } }));
  const rotateKey = () => {
    if (!window.confirm("Make a new key? The agent stops working until you put the new key in its .env file.")) return;
    run(async () => {
      const { host_secret_key } = await api<{ host_secret_key: string }>(`/host/machines/${m.id}/new-key`, { method: "POST" });
      onNewKey(host_secret_key);
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold">{m.name}</h3>
        <StatusBadge m={m} />
        <span className="text-xs text-slate-500">
          {m.mode ? `${m.mode} mode · ` : ""}last seen {ago(m.last_seen)}
        </span>
        <div className="ml-auto flex gap-2">
          {m.approved && m.status !== "disabled" && (
            <button disabled={busy} onClick={togglePause} className="btn-secondary text-sm">
              {m.accepting ? "Pause new rentals" : "Resume rentals"}
            </button>
          )}
          <button disabled={busy} onClick={rotateKey} className="btn-secondary text-sm">New key</button>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-500">Payouts to UPI: {m.upi_id ?? "not set"}</p>

      {m.gpus.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">
          Waiting for your agent to connect… Once it runs, your GPU appears here automatically.
        </p>
      ) : (
        m.gpus.map((g) => <GpuRow key={g.id} g={g} config={config} onChange={onChange} />)
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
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
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <span className="font-medium">{g.model} · {g.vram_gb} GB</span>
      <span className="text-slate-600">{rental}</span>
      <label className="ml-auto flex items-center gap-1">
        ₹
        <input
          type="number" min={(config?.min_price_paise ?? 500) / 100} max={(config?.max_price_paise ?? 10000) / 100}
          step="1" value={price} onChange={(e) => setPrice(e.target.value)}
          className="w-20 rounded border border-slate-300 px-2 py-1"
        />
        /hour
      </label>
      <button onClick={save} className="btn-secondary py-1 text-sm">Save price</button>
      {msg && <span className="w-full text-xs text-slate-600">{msg}</span>}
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
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold">Add a machine</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Machine name
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="my-rtx3060"
                 className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
        </label>
        <label className="text-sm">
          Your UPI ID (for payouts)
          <input required value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis"
                 className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
        </label>
        <label className="text-sm">
          Price per hour (₹{min}–₹{max})
          <input required type="number" min={min} max={max} step="1" value={price}
                 onChange={(e) => setPrice(e.target.value)}
                 className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Name: lowercase letters, numbers and dashes. You keep {config?.host_share_percent ?? 65}% of the price.
      </p>
      <button disabled={busy} className="btn-primary">{busy ? "Adding…" : "Add machine & get agent key"}</button>
      {error && <p className="text-sm text-red-600">{error}</p>}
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
    <section className="rounded-xl border-2 border-blue-300 bg-blue-50 p-5">
      <h2 className="text-lg font-semibold">Connect “{name}”: one line to paste</h2>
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

      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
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
      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{line}</pre>
      <div className="mt-3 flex flex-wrap gap-3">
        <button onClick={copy} className="btn-primary">{copied ? "Copied ✓" : "Copy"}</button>
        <button onClick={onClose} className="btn-secondary">I saved it</button>
      </div>
      <p className="mt-3 text-sm text-slate-700">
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
      <h2 className="text-lg font-semibold">Recent rentals</h2>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th><th className="px-3 py-2">Machine</th>
              <th className="px-3 py-2">Hours</th><th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Renter paid</th><th className="px-3 py-2">Refunded</th>
              <th className="px-3 py-2">You earn</th>
            </tr>
          </thead>
          <tbody>
            {e.recent.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2">{new Date(r.created_at).toLocaleDateString()}</td>
                <td className="px-3 py-2">{r.machine}</td>
                <td className="px-3 py-2">{r.hours}</td>
                <td className="px-3 py-2">{r.status}</td>
                <td className="px-3 py-2">{rupees(r.total_paid_paise)}</td>
                <td className="px-3 py-2">{rupees(r.refunded_paise)}</td>
                <td className="px-3 py-2">
                  {r.host_share_paise === null ? "pending" : rupees(r.host_share_paise)}
                  {r.paid_out && <span className="ml-1 text-xs text-green-700">paid</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {e.payouts.length > 0 && (
        <>
          <h2 className="text-lg font-semibold">Payouts</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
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
