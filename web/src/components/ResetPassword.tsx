"use client";
// The link in the "reset your password" email opens this page. Supabase reads the token
// from the link and logs the user in for this one purpose; here they choose a new password.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useAuth } from "./AuthProvider";
import { friendly } from "./LoginForm";

export function ResetPassword() {
  const { session, loading } = useAuth();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  if (loading) return <p className="text-muted">Checking your link…</p>;
  if (!session || !supabase) {
    return (
      <div className="mx-auto max-w-sm pt-4">
        <h1 className="text-2xl font-semibold tracking-tight">This link has expired</h1>
        <p className="mt-2 text-sm text-muted">
          Reset links work once and only for a short time.{" "}
          <Link href="/login" className="text-ink underline underline-offset-2">Ask for a new one</Link> from the log in page.
        </p>
      </div>
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const { error } = await supabase!.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMessage(friendly(error.message));
    router.push("/gpus");
  }

  return (
    <div className="mx-auto max-w-sm pt-4">
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1 text-sm text-muted">For {session.user.email}</p>
      <form onSubmit={save} className="card mt-6 space-y-4 p-6">
        <div>
          <label htmlFor="new-password" className="label">New password</label>
          <input id="new-password" type="password" required minLength={6} autoComplete="new-password"
                 placeholder="At least 6 characters" value={password}
                 onChange={(e) => setPassword(e.target.value)} className="input" />
        </div>
        <button disabled={busy} className="btn-primary w-full py-2.5">{busy ? "Saving…" : "Save and log in"}</button>
        {message && <p className="text-sm text-danger" role="alert">{message}</p>}
      </form>
    </div>
  );
}
