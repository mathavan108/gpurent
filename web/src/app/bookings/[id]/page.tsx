import { Suspense } from "react";
import { BookingDetail } from "@/components/BookingDetail";

export default function BookingPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">Loading…</p>}>
      <BookingDetail />
    </Suspense>
  );
}
