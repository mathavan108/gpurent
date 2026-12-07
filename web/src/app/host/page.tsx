import { Suspense } from "react";
import { HostDashboard } from "@/components/HostDashboard";

export default function HostPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">Loading…</p>}>
      <HostDashboard />
    </Suspense>
  );
}
