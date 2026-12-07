"use client";
// Email + password log in / sign up through Supabase Auth.
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

// Supabase's messages, said the way a person would
function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/already registered/i.test(message)) return "This email already has an account. Log in instead.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first (check your inbox and spam).";
  if (/password should be/i.test(message)) return "Use at least 6 characters for the password.";
  if (/rate limit/i.test(message)) return "Too many tries. Wait a minute and try again.";
  return message;
}

export function LoginForm() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const next = useSearchParams().get("next") ?? "/";

  if (!supabase) {
    return (
      <p className="text-red-700">
        Login is not set up: add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to web/.env.local
      </p>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const { data, error } =
      mode === "login"
        ? await supabase!.auth.signInWithPassword({ email, password })
        : await supabase!.auth.signUp({ email, password });
    setBusy(false);
    if (error) return setMessage({ text: friendly(error.message) });
    if (!data.session) {
      // Supabase answers a sign-up for an existing email with an empty user, not an error
      if (mode === "signup" && data.user?.identities?.length === 0) {
        setMode("login");
        return setMessage({ text: "This email already has an account. Log in with your password." });
      }
      return setMessage({ text: "Almost there: open the link we emailed you, then log in.", ok: true });
    }
    router.push(next.startsWith("/") ? next : "/"); // only go to pages on our own site
  }

  const switchTo = (m: "login" | "signup") => { setMode(m); setMessage(null); };

  return (
    <div className="mx-auto max-w-sm pt-4">
      <h1 className="text-2xl font-semibold tracking-tight">
        {mode === "login" ? "Welcome back" : "Create your account"}
      </h1>
      <p className="mt-1 text-sm text-muted">
        {mode === "login" ? "Log in to book a GPU or manage your machines." : "Takes ten seconds. Use your college or personal email."}
      </p>

      <form onSubmit={submit} className="card mt-6 space-y-4 p-6">
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" type="email" required autoComplete="email" placeholder="you@college.edu"
                 value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="password" className="label">Password</label>
            <button type="button" onClick={() => setShowPassword(!showPassword)} className="text-xs text-muted hover:text-ink">
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          <input id="password" type={showPassword ? "text" : "password"} required minLength={6}
                 autoComplete={mode === "login" ? "current-password" : "new-password"}
                 placeholder={mode === "signup" ? "At least 6 characters" : ""}
                 value={password} onChange={(e) => setPassword(e.target.value)} className="input" />
        </div>
        <button disabled={busy} className="btn-primary w-full py-2.5">
          {busy ? "One moment…" : mode === "login" ? "Log in" : "Create account"}
        </button>
        {message && (
          <p className={`text-sm ${message.ok ? "text-go" : "text-red-700"}`} role="alert">{message.text}</p>
        )}
      </form>

      <p className="mt-4 text-center text-sm text-muted">
        {mode === "login" ? (
          <>New here? <button onClick={() => switchTo("signup")} className="font-medium text-ink underline underline-offset-2">Create an account</button></>
        ) : (
          <>Already have one? <button onClick={() => switchTo("login")} className="font-medium text-ink underline underline-offset-2">Log in</button></>
        )}
      </p>
    </div>
  );
}
