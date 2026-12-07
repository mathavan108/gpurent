// Supabase client for the browser: handles sign up / log in and keeps the session.
// The backend checks the login token Supabase gives us (see backend/app/auth.py).
import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
// The "anon" key or the newer "publishable" key: both are safe to show in the browser.
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
