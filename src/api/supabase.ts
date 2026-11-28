import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null when env vars are missing: the app runs offline (local clock, fixtures). */
export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null;
export const isOnline = supabase !== null;

/** Unique violation: treat as success and re-select the winner's row. */
export const isUniqueViolation = (e: { code?: string } | null | undefined) => e?.code === '23505';
