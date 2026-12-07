import { Suspense } from "react";
import { MyBookings } from "@/components/MyBookings";

export default function BookingsPage() {
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">My bookings</h1>
      <Suspense fallback={null}>
        <MyBookings />
      </Suspense>
    </>
  );
}
