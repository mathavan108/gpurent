"use client";
// Email + password log in / sign up / forgot password, through Supabase Auth.
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Mode = "login" | "signup" | "forgot";

// Supabase's messages, said the way a person would
export function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/already registered/i.test(message)) return "This email already has an account. Log in instead.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first (check your inbox and spam).";
  if (/password should be/i.test(message)) return "Use at least 6 characters for the password.";
  if (/rate limit|security purposes/i.test(message)) return "Too many tries. Wait a minute and try again.";
  if (/same.*password|different from the old/i.test(message)) return "Pick a password you haven't used before.";
  return message;
}

const TEXT: Record<Mode, { title: string; sub: string; button: string }> = {
  login: { title: "Welcome back", sub: "Log in to book a GPU or manage your machines.", button: "Log in" },
  signup: { title: "Create your account", sub: "Takes ten seconds. Use your college or personal email.", button: "Create account" },
  forgot: { title: "Reset your password", sub: "We'll email you a link to choose a new one.", button: "Send reset link" },
};

export function LoginForm() {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const next = useSearchParams().get("next") ?? "/gpus";

  if (!supabase) {
    return (
      <p className="text-danger">
        Login is not set up: add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to web/.env.local
      </p>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);

    if (mode === "forgot") {
      const { error } = await supabase!.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      setBusy(false);
      if (error) return setMessage({ text: friendly(error.message) });
      // Same answer whether or not the email has an account, so nobody can probe emails
      return setMessage({ text: "If that email has an account, a reset link is on its way. Check spam too.", ok: true });
    }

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
    router.push(next.startsWith("/") ? next : "/gpus"); // only go to pages on our own site
  }

  const switchTo = (m: Mode) => { setMode(m); setMessage(null); };
  const t = TEXT[mode];
  const tab = (on: boolean) =>
    `flex-1 rounded-full py-2.5 text-sm font-medium transition ${on ? "bg-line text-ink" : "text-muted hover:text-ink"}`;

  return (
    <div className="enter mx-auto grid max-w-5xl overflow-hidden rounded-3xl border border-line md:grid-cols-[1fr_1.1fr]">
      {/* Left: what you get */}
      <aside className="relative hidden flex-col justify-center gap-8 overflow-hidden bg-surface p-12 md:flex">
        <div className="orb -top-24 -left-24 h-72 w-72 bg-accent opacity-20" />
        <h2 className="relative text-4xl leading-tight font-bold tracking-[-0.03em]">A real GPU,<br />without buying one.</h2>
        <ul className="relative space-y-3">
          <Perk title="Ready in about a minute">Jupyter, PyTorch and CUDA already installed</Perk>
          <Perk title="Pay only for what you book">UPI, 1, 2 or 4 hours, no wallet top-ups</Perk>
          <Perk title="Refund if it fails">Unused time comes back automatically</Perk>
        </ul>
      </aside>

      {/* Right: the form */}
      <div className="bg-paper p-8 sm:p-12">
        <h1 className="text-3xl font-bold tracking-[-0.03em]">{t.title}</h1>
        <p className="mt-1.5 text-sm text-muted">{t.sub}</p>

        {mode !== "forgot" && (
          <div className="mt-7 flex gap-1 rounded-full border border-line bg-surface p-1" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => switchTo("login")} className={tab(mode === "login")}>Log in</button>
            <button type="button" role="tab" aria-selected={mode === "signup"} onClick={() => switchTo("signup")} className={tab(mode === "signup")}>Create account</button>
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input id="email" type="email" required autoComplete="email" placeholder="you@college.edu"
                   value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
          </div>
          {mode !== "forgot" && (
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
              {mode === "login" && (
                <button type="button" onClick={() => switchTo("forgot")} className="mt-2 text-xs text-muted hover:text-accent">
                  Forgot password?
                </button>
              )}
            </div>
          )}
          <button disabled={busy} className="btn-accent w-full py-3.5 text-[15px]">{busy ? "One moment…" : `${t.button} →`}</button>
          {message && (
            <p className={`text-sm ${message.ok ? "text-go" : "text-danger"}`} role="alert">{message.text}</p>
          )}
        </form>

        {mode === "forgot" && (
          <p className="mt-6 text-sm text-muted">
            Remembered it? <button onClick={() => switchTo("login")} className="font-medium text-ink underline underline-offset-2 hover:text-accent">Back to log in</button>
          </p>
        )}
      </div>
    </div>
  );
}

function Perk({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 rounded-2xl border border-line p-4 transition duration-200 hover:translate-x-1 hover:border-accent">
      <span className="font-bold text-accent" aria-hidden="true">✓</span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-sm text-muted">{children}</p>
      </div>
    </li>
  );
}
