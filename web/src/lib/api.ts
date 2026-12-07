// Calls to our FastAPI backend, with the logged-in user's token attached.
import { supabase } from "./supabase";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type GpuState = "available" | "booked" | "reserved" | "offline";

export interface Gpu {
  id: string;
  model: string;
  vram_gb: number;
  price_per_hour_paise: number;
  host_name: string;
  state: GpuState;
  booked_until: string | null;
}

export interface Checkout {
  mode: "fake" | "free" | "razorpay";
  key_id: string;
  order_id: string;
  amount_paise: number;
  currency: string;
  booking_id: string;
  kind: "booking" | "extension";
}

export type BookingStatus =
  | "pending_payment" | "paid" | "starting" | "running"
  | "ended" | "failed" | "refunded" | "expired";

export interface Booking {
  id: string;
  status: BookingStatus;
  failure_reason: string | null;
  gpu: { model: string; vram_gb: number };
  hours: number;
  extra_hours: number;
  price_per_hour_paise: number;
  amount_paise: number;
  total_paid_paise: number;
  refund_due_paise: number;
  refunded_paise: number;
  start_time: string | null;
  end_time: string | null;
  created_at: string;
  notebook_url: string | null;
  checkout: Checkout | null;
  server_time: string;
}

export interface Me {
  id: string;
  email: string;
  is_admin: boolean;
}

// ---- Host side ("Rent out your GPU") ----
export interface MachineGpu {
  id: string;
  model: string;
  vram_gb: number;
  price_per_hour_paise: number;
  booking_status: BookingStatus | null;
  end_time: string | null;
}

export interface Machine {
  id: string;
  name: string;
  upi_id: string | null;
  status: "online" | "offline" | "disabled";
  approved: boolean;
  accepting: boolean;
  mode: string | null;
  last_seen: string | null;
  default_price_paise: number | null;
  gpus: MachineGpu[];
}

export interface HostConfig {
  min_price_paise: number;
  max_price_paise: number;
  host_share_percent: number;
}

export interface Earnings {
  totals: { earned_paise: number; owed_paise: number; paid_out_paise: number; bookings: number };
  recent: {
    id: string; machine: string; model: string; hours: number; status: BookingStatus;
    total_paid_paise: number; refunded_paise: number; host_share_paise: number | null;
    created_at: string; paid_out: boolean;
  }[];
  payouts: {
    id: string; machine: string; amount_paise: number; period_start: string; period_end: string;
    upi_reference: string; created_at: string;
  }[];
  host_share_percent: number;
}

// ---- Admin ----
export interface AdminHost {
  id: string;
  name: string;
  status: "online" | "offline" | "disabled";
  approved: boolean;
  accepting: boolean;
  mode: string | null;
  upi_id: string | null;
  last_seen: string | null;
  owner_name: string | null;   // full name, admins only
  owner_email: string | null;
  gpus: { model: string; vram_gb: number; price_per_hour_paise: number }[] | null;
  bookings_30d: number;
  host_failures_30d: number;
}

export interface Owed {
  id: string;
  name: string;
  upi_id: string | null;
  owner_name: string | null;   // full name, admins only
  owner_email: string | null;
  bookings: number;
  owed_paise: number;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (session) headers.Authorization = `Bearer ${session.access_token}`;

  const res = await fetch(API_URL + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.detail ?? `Request failed (${res.status})`);
  return data as T;
}

export interface AdminBooking {
  id: string;
  status: BookingStatus;
  failure_reason: string | null;
  hours: number;
  price_per_hour_paise: number;
  total_paid_paise: number;
  refund_due_paise: number;
  refunded_paise: number;
  host_share_paise: number | null;
  start_time: string | null;
  end_time: string | null;
  created_at: string;
  renter_email: string;
  model: string;
  machine: string;
}

// "free" while testing with friends (no payment step), "razorpay" or "fake" otherwise.
// Asked once per page load: the GPU list answers it, no login needed.
export type PaymentsMode = "free" | "fake" | "razorpay";
let modePromise: Promise<PaymentsMode> | null = null;
export function paymentsMode(): Promise<PaymentsMode> {
  modePromise ??= api<{ payments?: PaymentsMode }>("/gpus")
    .then((d) => d.payments ?? "razorpay")
    .catch(() => { modePromise = null; return "razorpay" as const; });
  return modePromise;
}
