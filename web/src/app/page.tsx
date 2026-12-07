// Home page = "About": what gpurent is, how it works, what you can build, for GPU owners, FAQ.
// Scroll effects come from classes in globals.css (reveal, hero-out, tilt-in, light-up, hscroll ...).
import Link from "next/link";

const KEYWORDS = ["RTX 3060", "PyTorch", "Stable Diffusion", "CUDA", "TensorFlow", "Hugging Face", "Jupyter"];

export default function Home() {
  return (
    <div className="overflow-x-clip">
      <div className="scroll-progress" aria-hidden="true" />

      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden">
        <div className="orb -top-32 -left-40 h-[520px] w-[520px] bg-accent" />
        <div className="orb top-32 -right-48 h-[560px] w-[560px] bg-accent-2 [animation-delay:-6s]" />
        <div className="hero-out relative mx-auto flex max-w-6xl flex-wrap items-center gap-14 px-5 pt-24 pb-20 lg:pt-32">
          <div className="min-w-0 flex-[1_1_480px]">
            <h1 className="text-5xl leading-none font-bold tracking-[-0.04em] sm:text-7xl">
              Rent a GPU<br />by the hour.<br />
              <span className="text-accent">Code anywhere.</span>
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-relaxed text-muted">
              Pick a GPU, pay with UPI, and get your own Jupyter notebook in about a minute. Your clock starts only
              when the notebook is ready.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/gpus" className="btn-accent px-6 py-3.5 text-[15px]">Find a GPU <span aria-hidden="true">→</span></Link>
              <Link href="#hosts" className="btn-secondary px-6 py-3.5 text-[15px]">Rent out your GPU</Link>
            </div>
          </div>
          <NotebookPreview />
        </div>
      </section>

      {/* ---------- Sliding keywords ---------- */}
      <div className="marquee-wrap overflow-hidden border-y border-line bg-raised py-5" aria-hidden="true">
        <div className="marquee font-display text-2xl font-semibold text-[#3a4555]">
          {[...KEYWORDS, ...KEYWORDS].map((k, i) => (
            <span key={i} className="flex items-center gap-14">{k}<span className="text-accent">✦</span></span>
          ))}
        </div>
      </div>

      {/* ---------- Quick facts ---------- */}
      <section className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-5 pt-20 lg:grid-cols-4">
        <Fact big="~1 min" color="text-accent">to a ready notebook</Fact>
        <Fact big="1 · 2 · 4 h" color="text-accent-2">extend anytime</Fact>
        <Fact big="UPI" color="text-ink">GPay, PhonePe, Paytm</Fact>
        <Fact big="Refund" color="text-ink">automatic if a machine fails</Fact>
      </section>

      {/* ---------- How it works (title stays, steps light up) ---------- */}
      <section id="how" className="mx-auto flex max-w-6xl flex-wrap items-start gap-14 px-5 py-28">
        <div className="min-w-0 flex-[1_1_320px] lg:sticky lg:top-32">
          <p className="text-sm font-semibold text-accent">How it works</p>
          <h2 className="mt-3 text-5xl leading-[1.05] font-bold tracking-[-0.04em]">Four steps.<br />Zero setup.</h2>
          <p className="mt-4 text-lg text-muted">Nothing to install on your laptop. Even a phone works.</p>
        </div>
        <ol className="flex min-w-0 flex-[1_1_520px] flex-col gap-4">
          <Step n="01" title="Pick a GPU">See memory, price and what each one is good for.</Step>
          <Step n="02" title="Pay with UPI">Choose 1, 2 or 4 hours and pay once. No wallet, no card.</Step>
          <Step n="03" title="Open your notebook">
            Private JupyterLab with PyTorch and CUDA. Run <code className="font-mono text-[0.9em] text-accent">torch.cuda.is_available()</code> and you&apos;re in.
          </Step>
          <Step n="04" title="Keep your files">/workspace is saved when time runs out. Download it from your booking.</Step>
        </ol>
      </section>

      {/* ---------- What you can build (cards slide sideways while you scroll) ---------- */}
      <section id="build" className="hscroll border-y border-line bg-raised">
        <div className="hscroll-sticky py-16">
          <div className="mx-auto mb-9 flex w-full max-w-6xl flex-wrap items-end justify-between gap-3 px-5">
            <h2 className="text-5xl font-bold tracking-[-0.04em]">What you can build</h2>
            <span className="text-sm text-muted">Keep scrolling →</span>
          </div>
          <div className="hscroll-track">
            <BuildCard icon={<IconGraph />} title="Train your own model">CNNs, transformers, your final-year project on a real GPU.</BuildCard>
            <BuildCard icon={<IconImage />} title="Generate images">Stable Diffusion on 12 GB cards, no free-tier queue.</BuildCard>
            <BuildCard icon={<IconChat />} title="Try open LLMs">Load small 4-bit models and fine-tune them on your own data.</BuildCard>
            <BuildCard icon={<IconCode />} title="Learn CUDA">Practise GPU programming for courses and interviews.</BuildCard>
            <BuildCard icon={<IconLayers />} title="Hackathon projects">Book 4 hours the night before the demo. Done.</BuildCard>
          </div>
        </div>
      </section>

      {/* ---------- For GPU owners ---------- */}
      <section id="hosts" className="mx-auto max-w-6xl px-5 pt-28 pb-10">
        <div className="zoom-in relative flex flex-wrap items-center gap-10 overflow-hidden rounded-[32px] bg-accent p-10 text-paper sm:p-16">
          <div className="absolute -top-36 -right-28 h-96 w-96 rounded-full bg-accent-2 opacity-60 blur-3xl" aria-hidden="true" />
          <div className="relative min-w-0 flex-[1_1_420px]">
            <p className="text-sm font-bold">For GPU owners</p>
            <h2 className="mt-3 text-4xl leading-[1.05] font-bold tracking-[-0.04em] sm:text-5xl">Your gaming GPU can earn while you sleep.</h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed">
              Install with one line, set your price, pause anytime. You keep 65% of every rental, paid weekly to your UPI.
            </p>
          </div>
          <div className="relative flex flex-col gap-3">
            <Link href="/host" className="btn bg-paper px-6 py-3.5 text-[15px] text-ink hover:text-ink">Add your machine →</Link>
            <Link href="#faq" className="btn border border-paper px-6 py-3.5 text-[15px] text-paper hover:text-paper">How payouts work</Link>
          </div>
        </div>
      </section>

      {/* ---------- FAQ ---------- */}
      <section id="faq" className="mx-auto max-w-3xl px-5 py-24">
        <h2 className="reveal mb-8 text-5xl font-bold tracking-[-0.04em]">Questions</h2>
        <div className="border-b border-line">
          <Faq q="What can I run?">
            Anything that fits in the GPU&apos;s memory and runs in Python: training small models, fine-tuning,
            Stable Diffusion, your college assignments. pip install works inside the notebook.
          </Faq>
          <Faq q="What if the machine goes offline?">
            We move you to another free GPU with your saved files and add back the lost minutes. If none is free,
            unused time is refunded to your UPI account automatically.
          </Faq>
          <Faq q="Who can see my notebook?">
            Only people with your link. Each rental runs in its own locked-down container that is deleted at the end.
          </Faq>
          <Faq q="Can I download my work?">
            Yes. After the session ends, your booking page has a download button for everything in /workspace.
          </Faq>
        </div>
      </section>

      {/* ---------- Last call ---------- */}
      <section className="reveal relative mx-auto max-w-6xl overflow-hidden px-5 py-28 text-center">
        <div className="orb top-10 left-[calc(50%-210px)] h-[420px] w-[420px] bg-accent-2 opacity-25" />
        <h2 className="relative text-5xl leading-none font-bold tracking-[-0.04em] sm:text-7xl">
          Your GPU is<br /><span className="text-accent">one click away.</span>
        </h2>
        <div className="relative mt-10">
          <Link href="/login?next=/gpus" className="btn-accent px-7 py-4 text-base">Create a free account →</Link>
        </div>
      </section>
    </div>
  );
}

// A fake notebook window, so people see what they get
function NotebookPreview() {
  return (
    <div className="tilt-in min-w-0 flex-[1_1_420px]">
      <div className="overflow-hidden rounded-3xl border border-line-strong bg-surface/90 shadow-[0_40px_80px_-40px_var(--color-accent)]">
        <div className="flex items-center gap-1.5 border-b border-line px-4 py-3">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" /><span className="h-3 w-3 rounded-full bg-[#febc2e]" /><span className="h-3 w-3 rounded-full bg-[#28c840]" />
          <span className="ml-3 text-xs text-muted">notebook.ipynb · RTX 3060</span>
          <span className="ml-auto font-mono text-xs text-accent">1:58:12 left</span>
        </div>
        <div className="p-6 font-mono text-[13px] leading-7">
          <div className="text-muted">In [1]:</div>
          <div><span className="text-accent-2">import</span> torch</div>
          <div>torch.cuda.get_device_name(0)</div>
          <div className="mt-1 text-accent">&apos;NVIDIA GeForce RTX 3060&apos;</div>
          <div className="mt-4 text-muted">In [2]:</div>
          <div>model.fit(train_ds, epochs=<span className="text-accent">10</span>)</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full w-[70%] bg-gradient-to-r from-accent to-accent-2" />
          </div>
          <div className="mt-1 text-muted">epoch 7/10 · loss 0.213</div>
        </div>
      </div>
    </div>
  );
}

function Fact({ big, color, children }: { big: string; color: string; children: React.ReactNode }) {
  return (
    <div className="card card-hover reveal p-6">
      <div className={`font-display text-3xl font-bold ${color}`}>{big}</div>
      <div className="mt-1.5 text-sm text-muted">{children}</div>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="card card-hover light-up flex items-start gap-6 p-7">
      <span className="font-display text-5xl leading-none font-bold text-accent">{n}</span>
      <div>
        <h3 className="mt-1 text-xl font-semibold">{title}</h3>
        <p className="mt-2 leading-relaxed text-muted">{children}</p>
      </div>
    </li>
  );
}

function BuildCard({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="group flex h-[340px] w-[320px] shrink-0 flex-col justify-end rounded-3xl border border-line bg-surface p-6 transition duration-300 even:bg-[#171c24] hover:scale-[1.03] hover:-rotate-1 hover:border-accent">
      <div className="mb-auto text-accent transition duration-300 group-hover:-translate-y-2 group-hover:rotate-6">{icon}</div>
      <h3 className="mb-2 text-2xl font-semibold">{title}</h3>
      <p className="leading-relaxed text-muted">{children}</p>
    </div>
  );
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details className="reveal group border-t border-line py-6">
      <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-medium transition-colors hover:text-accent [&::-webkit-details-marker]:hidden">
        {q}
        <span className="text-2xl transition-transform duration-300 group-open:rotate-45 group-open:text-accent">+</span>
      </summary>
      <p className="mt-3 leading-relaxed text-muted">{children}</p>
    </details>
  );
}

// Small line icons (decorative)
const svg = { width: 48, height: 48, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true } as const;
const IconGraph = () => <svg {...svg}><circle cx="6" cy="6" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="12" r="2" /><path d="M8 7l8 4M8 17l8-4" /></svg>;
const IconImage = () => <svg {...svg}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>;
const IconChat = () => <svg {...svg}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 10h8" /></svg>;
const IconCode = () => <svg {...svg}><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></svg>;
const IconLayers = () => <svg {...svg}><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></svg>;
