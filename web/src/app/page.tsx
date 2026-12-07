import { Suspense } from "react";
import Link from "next/link";
import { GpuList, GpuListSkeleton } from "@/components/GpuList";

export default function Home() {
  return (
    <div className="space-y-16">
      <section className="grid gap-10 md:grid-cols-[1.7fr_1fr] md:items-end">
        <div>
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight lg:text-[2.85rem]">
            A real GPU for an hour.
            <span className="block text-muted">Paid with UPI, ready in a minute.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted">
            Pick a machine, pay for 1, 2 or 4 hours, and you get your own Jupyter notebook with PyTorch
            and CUDA in the browser. No credit card, no cloud account, no setup.
          </p>
        </div>
        <dl className="card divide-y divide-line text-sm">
          <Fact term="The clock starts">when your notebook is ready, not when you pay</Fact>
          <Fact term="Your files">in /workspace are saved when time runs out</Fact>
          <Fact term="If a machine drops">you move to another GPU or get unused time back</Fact>
        </dl>
      </section>

      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-xl font-semibold tracking-tight">GPUs</h2>
          <span className="font-mono text-xs text-muted">refreshes every 10 s</span>
        </div>
        <Suspense fallback={<GpuListSkeleton />}>
          <GpuList />
        </Suspense>
        <p className="mt-4 text-xs text-muted">
          GPUs belong to community hosts. Don&apos;t upload passwords, keys or private data to a notebook.
        </p>
      </section>

      <section className="grid gap-10 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-5 space-y-5">
            <Step n="01" title="Choose a GPU and how long">1, 2 or 4 hours. The price is per hour, shown on the card.</Step>
            <Step n="02" title="Pay with any UPI app">GPay, PhonePe, Paytm or your bank app, through Razorpay.</Step>
            <Step n="03" title="Open your notebook">A private link opens JupyterLab. Run <code className="font-mono text-[0.9em]">torch.cuda.is_available()</code> and you&apos;re in.</Step>
            <Step n="04" title="Extend or let it end">Warnings at 10 and 5 minutes. Add an hour with one more payment.</Step>
          </ol>
        </div>
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Questions</h2>
          <div className="mt-5 divide-y divide-line border-y border-line">
            <Faq q="What can I run?">
              Anything that fits in the GPU&apos;s memory and runs in Python: training small models, fine-tuning,
              Stable Diffusion, your college assignments. pip install works inside the notebook.
            </Faq>
            <Faq q="Who can see my notebook?">
              Only people with your link. Each rental runs in its own locked-down container that is deleted at the end.
            </Faq>
            <Faq q="What if something breaks?">
              If the notebook can&apos;t start or the host goes offline, you&apos;re moved to another GPU or the unused
              time is refunded to your UPI account automatically.
            </Faq>
            <Faq q="Can I download my work?">
              Yes. After the session ends, your booking page has a download button for everything in /workspace.
            </Faq>
          </div>
        </div>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h2 className="font-semibold">Have an NVIDIA card that sits idle?</h2>
          <p className="text-sm text-muted">Rent it out while you sleep and keep 65% of every booking, paid weekly by UPI.</p>
        </div>
        <Link href="/host" className="btn-secondary">Rent out your GPU →</Link>
      </section>
    </div>
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3">
      <dt className="font-medium">{term}</dt>
      <dd className="text-muted">{children}</dd>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="font-mono text-sm text-accent">{n}</span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted">{children}</p>
      </div>
    </li>
  );
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details className="group py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
        {q}
        <span className="font-mono text-muted transition-transform group-open:rotate-45">+</span>
      </summary>
      <p className="mt-2 text-sm text-muted">{children}</p>
    </details>
  );
}
