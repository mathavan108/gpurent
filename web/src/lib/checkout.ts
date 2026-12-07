// Paying for a booking or an extension.
//
// Real mode: open Razorpay Checkout (UPI etc.). When the payment succeeds Razorpay gives us
// payment_id + order_id + signature, and we send them to the backend, which checks them.
// Fake mode: the backend pretends to be Razorpay, so you can test without an account.
import { api, Booking, Checkout } from "./api";
import { rupees } from "./format";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

interface PaymentResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

function loadRazorpayScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Razorpay"));
    document.body.appendChild(s);
  });
}

function openRazorpay(c: Checkout, email: string): Promise<PaymentResult | null> {
  return new Promise((resolve) => {
    const rzp = new window.Razorpay!({
      key: c.key_id,
      amount: c.amount_paise,
      currency: c.currency,
      order_id: c.order_id,
      name: "GPU Rental",
      description: c.kind === "extension" ? "Extend 1 hour" : "GPU booking",
      prefill: { email },
      handler: (resp: PaymentResult) => resolve(resp),
      modal: { ondismiss: () => resolve(null) }, // user closed the window
    });
    rzp.open();
  });
}

/** Pay; returns the updated booking, or null if the user cancelled. */
export async function pay(c: Checkout, email: string): Promise<Booking | null> {
  let result: PaymentResult | null;
  if (c.mode === "free") {
    // Testing phase: nothing to pay, confirm straight away
    result = await api<PaymentResult>("/payments/fake-checkout", { method: "POST", body: { order_id: c.order_id } });
  } else if (c.mode === "fake") {
    const ok = window.confirm(`TEST MODE: pretend to pay ${rupees(c.amount_paise)} with UPI?`);
    result = ok ? await api<PaymentResult>("/payments/fake-checkout", { method: "POST", body: { order_id: c.order_id } }) : null;
  } else {
    await loadRazorpayScript();
    result = await openRazorpay(c, email);
  }
  if (!result) return null;
  return api<Booking>("/payments/verify", { method: "POST", body: result });
}
