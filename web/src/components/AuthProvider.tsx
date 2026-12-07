"use client";
// Keeps track of who is logged in (and whether they are an admin) for every page.
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Session } from "@supabase/supabase-js";
import { api, Me } from "@/lib/api";
import { supabase } from "@/lib/supabase";

interface AuthState {
  session: Session | null;
  me: Me | null; // our backend's view of the user (is_admin)
  loading: boolean;
}

const AuthContext = createContext<AuthState>({ session: null, me: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Without Supabase settings there is nothing to load
  const [state, setState] = useState<AuthState>({ session: null, me: null, loading: supabase !== null });

  useEffect(() => {
    if (!supabase) return;
    const update = (session: Session | null) => {
      if (!session) return setState({ session: null, me: null, loading: false });
      setState((s) => ({ ...s, session, loading: false }));
      api<Me>("/me").then((me) => setState((s) => ({ ...s, me })), () => {});
    };
    supabase.auth.getSession().then(({ data }) => update(data.session));
    // Update when the user logs in or out
    const { data } = supabase.auth.onAuthStateChange((_event, session) => update(session));
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

const noSubscribe = () => () => {};
const LOADING: AuthState = { session: null, me: null, loading: true };

export function useAuth() {
  const state = useContext(AuthContext);
  // While React is still matching the server HTML ("hydrating"), always say "loading",
  // like the server did. Otherwise a page that hydrates late sees a different state
  // and React reports a hydration error.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated ? state : LOADING;
}
