import { Suspense } from "react";
import { MyBookings } from "@/components/MyBookings";

export default function BookingsPage() {
  return (
    <Suspense fallback={null}>
      <MyBookings />
    </Suspense>
  );
}
