import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// import.meta.env is undefined under tsx (scripts): treat that as no client.
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const url = env.VITE_SUPABASE_URL;
const anon = env.VITE_SUPABASE_ANON_KEY;

/** null when env vars are missing: the app runs offline (local clock, fixtures). */
export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null;
export const isOnline = supabase !== null;

/** Unique violation: treat as success and re-select the winner's row. */
export const isUniqueViolation = (e: { code?: string } | null | undefined) => e?.code === '23505';
