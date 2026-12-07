import { Suspense } from "react";
import { GpuList } from "@/components/GpuList";

export default function Home() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Rent a GPU by the hour</h1>
      <p className="mt-1 text-slate-600">
        Pick a GPU, pay with UPI, and get a private Jupyter notebook with PyTorch in your browser.
      </p>
      <p className="mt-2 mb-6 text-xs text-slate-500">
        GPUs belong to community hosts. Don&apos;t upload passwords, keys or private data to a notebook.
      </p>
      <Suspense fallback={<p className="text-slate-500">Loading GPUs…</p>}>
        <GpuList />
      </Suspense>
    </>
  );
}
