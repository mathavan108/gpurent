import { Suspense } from "react";
import { AdminPanel } from "@/components/AdminPanel";

export default function AdminPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">Loading…</p>}>
      <AdminPanel />
    </Suspense>
  );
}
