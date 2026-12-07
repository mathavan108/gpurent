"use client";
// "Rent out your GPU": add machines, see their status, set prices, pause, see earnings.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, API_URL, BookingStatus, Earnings, HostConfig, Machine, MachineGpu } from "@/lib/api";
import { ago, hhmm, rupees } from "@/lib/format";
import { useAuth } from "./AuthProvider";

// "priya@okaxis" -> "pr•••@okaxis", so the full UPI ID isn't shown on screen
function maskUpi(upi: string | null) {
  if (!upi) return "not set";
  const [who, bank] = upi.split("@");
  return `${who.slice(0, 2)}•••@${bank ?? ""}`;
}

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

  // Not logged in: explain what renting out means
  if (!session) return <HostPitch share={share} />;

  return (
    <div className="flex flex-col gap-7">
      <div className="enter flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="font-display text-4xl font-bold tracking-tight">Your machines</h1>
          <p className="mt-1.5 text-muted">
            You keep <b className="text-ink">{share}%</b> of every rental, paid every Monday to your UPI.
          </p>
        </div>
        <a href="#add" className="btn-accent">+ Add a machine</a>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
      {earnings && <EarningsSummary e={earnings} upi={machines?.[0]?.upi_id ?? null} />}

      {newKey && <KeyPanel name={newKey.name} secret={newKey.key} onClose={() => setNewKey(null)} />}

      {machines === null ? (
        <p className="text-muted">Loading…</p>
      ) : machines.length === 0 ? (
        <p className="card p-6 text-muted">No machines yet. Add your first one below; it takes about 5 minutes.</p>
      ) : (
        machines.map((m) => (
          <MachineCard key={m.id} m={m} config={config} share={share} onChange={load}
                       onNewKey={(key) => setNewKey({ name: m.name, key })} />
        ))
      )}

      <AddMachine config={config} onAdded={(name, key) => { setNewKey({ name, key }); load(); }} />

      {earnings && <RecentRentals e={earnings} share={share} />}
    </div>
  );
}

function HostPitch({ share }: { share: number }) {
  const points = [
    ["What you need", "An NVIDIA GPU (GTX 16xx / RTX), Windows or Ubuntu, and a steady internet connection."],
    ["Your files stay yours", "Renters run inside a locked-down container with no access to your disk."],
    ["Stay online", "If your machine drops mid-rental, the renter is moved or refunded and that time isn't paid."],
  ];
  return (
    <section className="enter grid gap-8 md:grid-cols-[1.3fr_1fr] md:items-center">
      <div>
        <h1 className="font-display text-4xl font-bold tracking-tight">Rent out your GPU</h1>
        <p className="mt-3 text-muted">
          Your gaming laptop or PC earns money while you&apos;re not using it. Students rent it by the
          hour for a Jupyter notebook, and you keep <b className="text-ink">{share}%</b> of every booking,
          paid to your UPI ID every week.
        </p>
        <Link href="/login?next=/host" className="btn-accent mt-6">Log in to add your machine →</Link>
      </div>
      <dl className="card divide-y divide-line text-sm">
        {points.map(([t, d]) => (
          <div key={t} className="px-5 py-4">
            <dt className="font-semibold">{t}</dt>
            <dd className="mt-0.5 text-muted">{d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Host's share per day for the last 7 days (from recent rentals), today last
function last7Days(e: Earnings) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return d.toDateString();
  });
  const sums = days.map(() => 0);
  for (const r of e.recent) {
    const i = days.indexOf(new Date(r.created_at).toDateString());
    if (i >= 0) sums[i] += r.host_share_paise ?? 0;
  }
  return sums;
}

function EarningsSummary({ e, upi }: { e: Earnings; upi: string | null }) {
  const bars = last7Days(e);
  const top = Math.max(...bars, 1);
  const lastPayout = e.payouts[0];
  return (
    <section className="enter grid gap-3.5 sm:grid-cols-3">
      <div className="card card-hover p-5.5">
        <p className="text-sm text-muted">Earned in total</p>
        <p className="mt-1.5 font-display text-3xl font-bold">{rupees(e.totals.earned_paise)}</p>
        <div className="mt-3.5 flex h-10 items-end gap-1.5" aria-label="Earnings over the last 7 days">
          {bars.map((v, i) => (
            <span key={i} title={rupees(v)}
                  className={`flex-1 rounded ${i === 6 ? "bg-accent" : "bg-line"}`}
                  style={{ height: `${Math.max(8, (v / top) * 100)}%` }} />
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted">last 7 days · today in green</p>
      </div>
      <div className="card card-hover border-accent p-5.5">
        <p className="text-sm text-muted">Next payout</p>
        <p className="mt-1.5 font-display text-3xl font-bold text-accent">{rupees(e.totals.owed_paise)}</p>
        <p className="mt-3.5 text-sm leading-relaxed">
          Monday, by UPI to<br /><span className="font-mono text-muted">{maskUpi(upi)}</span>
        </p>
      </div>
      <div className="card card-hover p-5.5">
        <p className="text-sm text-muted">Paid out to you</p>
        <p className="mt-1.5 font-display text-3xl font-bold">{rupees(e.totals.paid_out_paise)}</p>
        <p className="mt-3.5 text-sm leading-relaxed text-muted">
          {lastPayout ? (
            <>{e.payouts.length} payout{e.payouts.length > 1 ? "s" : ""} · last on{" "}
              {new Date(lastPayout.created_at).toLocaleDateString([], { day: "numeric", month: "short" })}
              <br />UTR {lastPayout.upi_reference}</>
          ) : "No payouts yet"}
        </p>
      </div>
    </section>
  );
}

function StatusBadge({ m }: { m: Machine }) {
  const [label, style, live] =
    m.status === "disabled" ? ["Disabled by admin", "border-danger/30 bg-danger/10 text-danger", false]
    : !m.approved ? [m.status === "online" ? "Online · waiting for approval" : "Waiting for approval", "border-warn/30 bg-warn/10 text-warn", false]
    : m.status !== "online" ? ["Offline", "border-line bg-line text-muted", false]
    : !m.accepting ? ["Paused", "border-line bg-line text-muted", false]
    : ["Online", "border-go/30 bg-go/10 text-go", true];
  return <span className={`tag ${style}`}><span className={`dot ${live ? "animate-pulse" : ""}`} />{label}</span>;
}

// On/off switch for "Taking rentals"
function Switch({ on, disabled, onClick }: { on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="Take new rentals"
            disabled={disabled} onClick={onClick}
            className={`relative h-6.5 w-11 flex-none rounded-full transition-colors disabled:opacity-50
                        ${on ? "bg-accent" : "bg-line-strong"}`}>
      <i className={`absolute top-0.75 h-5 w-5 rounded-full transition-all
                     ${on ? "left-5.25 bg-paper" : "left-0.75 bg-muted"}`} />
    </button>
  );
}

function MachineCard({ m, config, share, onChange, onNewKey }: {
  m: Machine; config: HostConfig | null; share: number; onChange: () => void; onNewKey: (key: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(m.name);
  const [upi, setUpi] = useState(m.upi_id ?? "");
  const connected = m.gpus.length > 0;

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
    const msg = connected
      ? "Make a new key? The old one stops working right away; you then paste the new install line on that machine."
      : "Get a fresh install line? (For safety we never show the old key again, so this makes a new one.)";
    if (!window.confirm(msg)) return;
    run(async () => {
      const { host_secret_key } = await api<{ host_secret_key: string }>(`/host/machines/${m.id}/new-key`, { method: "POST" });
      onNewKey(host_secret_key);
    });
  };

  return (
    <div className="enter card p-6">
      <div className="flex flex-wrap items-center gap-3.5">
        <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-line ${connected ? "text-accent" : "text-muted"}`}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="3" y="5" width="18" height="12" rx="2" /><path d="M2 20h20" />
          </svg>
        </div>
        <div className="min-w-0 flex-[1_1_200px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-xl font-semibold">{m.name}</span>
            <StatusBadge m={m} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {connected ? <>{m.mode ? `${m.mode} · ` : ""}seen {ago(m.last_seen)}</> : "not connected yet"}
            {" · "}payouts to <span className="font-mono">{maskUpi(m.upi_id)}</span>
          </p>
        </div>
        {m.approved && m.status !== "disabled" && (
          <div className="flex items-center gap-2.5 text-sm">
            <span className="text-muted">Taking rentals</span>
            <Switch on={m.accepting} disabled={busy} onClick={togglePause} />
          </div>
        )}
        <button disabled={busy} onClick={() => setEditing(!editing)} className="btn-secondary px-4 py-2">Edit</button>
        <button disabled={busy} onClick={rotateKey} className="btn-secondary px-4 py-2">
          {connected ? "New key" : "Show install line"}
        </button>
      </div>

      {editing && (
        <form onSubmit={saveEdit} className="mt-5 grid gap-3 rounded-2xl border border-line bg-paper p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label>
            <span className="label">Machine name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </label>
          <label>
            <span className="label">UPI ID for payouts</span>
            <input required value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis" className="input" />
          </label>
          <div className="flex gap-2">
            <button disabled={busy} className="btn-accent">Save</button>
            <button type="button" onClick={() => { setEditing(false); setName(m.name); setUpi(m.upi_id ?? ""); }}
                    className="btn-secondary">Cancel</button>
          </div>
          <button type="button" disabled={busy} onClick={remove}
                  className="justify-self-start text-sm text-danger hover:underline sm:col-span-3">
            Remove this machine…
          </button>
        </form>
      )}

      {connected ? (
        m.gpus.map((g) => <GpuRow key={g.id} g={g} config={config} share={share} onChange={onChange} />)
      ) : (
        <div className="mt-5 grid gap-2.5 text-sm sm:grid-cols-3">
          <div className="rounded-xl border border-accent p-3.5"><b className="text-accent">✓ 1</b> Machine added</div>
          <div className="rounded-xl border border-dashed border-[#3a4555] p-3.5 text-muted"><b className="text-ink">2</b> Paste the install line on that PC</div>
          <div className="rounded-xl border border-dashed border-[#3a4555] p-3.5 text-muted"><b className="text-ink">3</b> We approve it, then you earn</div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

function GpuRow({ g, config, share, onChange }: {
  g: MachineGpu; config: HostConfig | null; share: number; onChange: () => void;
}) {
  const min = (config?.min_price_paise ?? 500) / 100;
  const max = (config?.max_price_paise ?? 10000) / 100;
  const saved = g.price_per_hour_paise / 100;
  const [price, setPrice] = useState(saved);
  const [msg, setMsg] = useState("");
  const running = g.booking_status === "running" && g.end_time;
  const step = (d: number) => { setMsg(""); setPrice((p) => Math.min(max, Math.max(min, p + d))); };

  async function save() {
    setMsg("");
    try {
      await api(`/host/gpus/${g.id}`, { method: "PATCH", body: { price_rupees: price } });
      setMsg("Saved. New rentals use this price.");
      onChange();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save");
    }
  }

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-7 rounded-2xl border border-line bg-paper p-5">
        <div className="min-w-0 flex-[1_1_240px]">
          <p className="font-semibold">{g.model} · {g.vram_gb} GB</p>
          <p className={`mt-1.5 flex items-center gap-2 text-sm ${g.booking_status ? "text-accent" : "text-muted"}`}>
            <span className={`dot h-1.75 w-1.75 ${g.booking_status ? "animate-pulse" : ""}`} />
            {running ? `Rented until ${hhmm(g.end_time!)} · earning now`
             : g.booking_status ? "Rental starting" : "Idle · waiting for a renter"}
          </p>
        </div>
        <div>
          <p className="mb-2 text-sm text-muted">Price per hour</p>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => step(-1)} aria-label="Lower price"
                    className="h-8.5 w-8.5 rounded-full border border-line-strong text-lg transition hover:border-accent hover:text-accent">−</button>
            <span className="min-w-16 text-center font-display text-2xl font-bold">₹{price}</span>
            <button type="button" onClick={() => step(1)} aria-label="Raise price"
                    className="h-8.5 w-8.5 rounded-full border border-line-strong text-lg transition hover:border-accent hover:text-accent">+</button>
          </div>
        </div>
        <div className="min-w-36">
          <p className="text-sm text-muted">You get</p>
          <p className="mt-1 font-display text-xl font-bold text-accent">{rupees(Math.round(price * share))}/h</p>
        </div>
        <button onClick={save} disabled={price === saved} className="btn-secondary px-4 py-2">Save price</button>
      </div>
      <p className="mt-2.5 text-xs text-muted">
        {msg || `Allowed range ₹${min}–₹${max}. New rentals use the new price; a running rental keeps its price.`}
      </p>
    </>
  );
}

function AddMachine({ config, onAdded }: { config: HostConfig | null; onAdded: (name: string, key: string) => void }) {
  const [ownerName, setOwnerName] = useState("");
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
        method: "POST", body: { owner_name: ownerName, name, upi_id: upi, price_rupees: Number(price) },
      });
      onAdded(r.machine.name, r.host_secret_key);
      setName("");
      window.scrollTo({ top: 0, behavior: "smooth" }); // the install line appears at the top
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add machine");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id="add" onSubmit={submit} className="enter card scroll-mt-24 p-7">
      <h2 className="font-display text-2xl font-semibold">Add a machine</h2>
      <p className="mt-1.5 mb-5 text-sm text-muted">
        Any NVIDIA GTX 16xx or RTX card on Windows or Ubuntu. You&apos;ll get one line to paste on that PC.
      </p>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <label>
          <span className="label">Your full name</span>
          <input required minLength={2} maxLength={80} autoComplete="name" value={ownerName}
                 onChange={(e) => setOwnerName(e.target.value)} placeholder="Priya Sharma" className="input" />
          <span className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            Only our team sees this. Renters never do.
          </span>
        </label>
        <label>
          <span className="label">Machine name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="my-rtx3060" className="input" />
        </label>
        <label>
          <span className="label">Your UPI ID (for payouts)</span>
          <input required value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis" className="input" />
        </label>
        <label>
          <span className="label">Price per hour (₹{min}–₹{max})</span>
          <input required type="number" min={min} max={max} step="1" value={price}
                 onChange={(e) => setPrice(e.target.value)} className="input" />
        </label>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button disabled={busy} className="btn-accent">{busy ? "Adding…" : "Add machine and get install line →"}</button>
        <span className="text-sm text-muted">Name: lowercase letters, numbers and dashes.</span>
      </div>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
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
    <section className="enter card border-accent p-6">
      <h2 className="font-display text-xl font-semibold">Connect “{name}”: one line to paste</h2>
      <p className="mt-1 text-sm text-warn">
        Copy it now: it contains this machine&apos;s secret key and is shown only once. Don&apos;t share it.
      </p>

      <div className="mt-4 flex gap-2">
        {(["windows", "linux"] as const).map((o) => (
          <button key={o} onClick={() => { setOs(o); setCopied(false); }}
                  className={`chip ${o === os ? "chip-on" : ""}`}>
            {o === "windows" ? "Windows" : "Ubuntu Linux"}
          </button>
        ))}
      </div>

      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted">
        {os === "windows" ? (
          <>
            <li>Install the latest <a className="underline hover:text-ink" href="https://www.nvidia.com/Download/index.aspx" target="_blank" rel="noreferrer">NVIDIA driver</a> and{" "}
              <a className="underline hover:text-ink" href="https://www.docker.com/products/docker-desktop/" target="_blank" rel="noreferrer">Docker Desktop</a>{" "}
              (keep the WSL 2 option). Restart, open Docker Desktop once.</li>
            <li>Open <b className="text-ink">PowerShell</b> (Start menu → type PowerShell), paste this line and press Enter:</li>
          </>
        ) : (
          <>
            <li>Install the NVIDIA driver, Docker and the NVIDIA Container Toolkit (GPU host guide, steps 2–4).</li>
            <li>Paste this line into a terminal and press Enter:</li>
          </>
        )}
      </ol>
      <pre className="mt-3 overflow-x-auto rounded-xl border border-line bg-paper p-4 font-mono text-xs break-all whitespace-pre-wrap text-accent">{line}</pre>
      <div className="mt-4 flex flex-wrap gap-3">
        <button onClick={copy} className="btn-accent">{copied ? "Copied ✓" : "Copy"}</button>
        <button onClick={onClose} className="btn-secondary">I saved it</button>
      </div>
      <p className="mt-4 text-sm text-muted">
        It checks the GPU, downloads everything (about 5 GB the first time) and starts the agent.
        Your GPU is detected automatically and shows <b className="text-ink">Online</b> here, then waits for our approval.
      </p>
    </section>
  );
}

// Status pill for a rental row
function RentalPill({ status }: { status: BookingStatus }) {
  const [label, style] =
    status === "running" || status === "starting" ? ["Running", "bg-go/10 text-go"]
    : status === "refunded" || status === "failed" ? ["Refunded", "bg-danger/10 text-danger"]
    : status === "ended" ? ["Ended", "bg-line text-muted"]
    : [status.replace("_", " "), "bg-line text-muted"];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs capitalize ${style}`}>{label}</span>;
}

function shortDate(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today, ${hhmm(iso)}`;
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

function RecentRentals({ e, share }: { e: Earnings; share: number }) {
  if (e.recent.length === 0 && e.payouts.length === 0) return null;
  // rentals and payouts in one list, newest first
  const rows = [
    ...e.recent.map((r) => ({ at: r.created_at, key: r.id, node: (
      <>
        <span className="w-32 text-muted">{shortDate(r.created_at)}</span>
        <span className="flex-1">{r.machine} · {r.hours} h</span>
        <RentalPill status={r.status} />
        <span className={`w-24 text-right font-display ${r.host_share_paise ? "font-semibold" : "text-muted"}`}>
          {r.host_share_paise === null ? "pending" : r.host_share_paise > 0 ? `+${rupees(r.host_share_paise)}` : "₹0"}
        </span>
      </>
    ) })),
    ...e.payouts.map((p) => ({ at: p.created_at, key: p.id, node: (
      <>
        <span className="w-32 text-muted">{shortDate(p.created_at)}</span>
        <span className="flex-1">Payout · {p.machine} · {p.period_start} to {p.period_end}</span>
        <span className="rounded-full bg-go/10 px-2.5 py-0.5 text-xs text-go">Paid · UTR {p.upi_reference}</span>
        <span className="w-24 text-right font-display font-semibold">{rupees(p.amount_paise)}</span>
      </>
    ) })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section className="enter card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5.5 pb-3.5">
        <h2 className="font-display text-2xl font-semibold">Recent rentals</h2>
        <span className="text-sm text-muted">You earn {share}% of what the renter paid</span>
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flex flex-wrap items-center gap-4 border-t border-line px-5 py-3.5 text-sm transition-colors hover:bg-[#171c24]">
          {r.node}
        </div>
      ))}
    </section>
  );
}
