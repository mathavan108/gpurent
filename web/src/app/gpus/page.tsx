import { Suspense } from "react";
import { GpuList, GpuListSkeleton } from "@/components/GpuList";

export const metadata = { title: "Find a GPU — gpurent" };

// "Find a GPU": cards on the left, your booking on the right
export default function GpusPage() {
  return (
    <Suspense fallback={<GpuListSkeleton />}>
      <GpuList />
    </Suspense>
  );
}
