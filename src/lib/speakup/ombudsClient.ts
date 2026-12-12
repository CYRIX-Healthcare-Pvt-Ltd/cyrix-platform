/**
 * The ombudsperson's own Supabase client. A separate storage key, so signing in here never replaces, reads
 * or signs out the employee session the same browser may hold for the portal, and the other way round.
 */
import { createClient } from '@supabase/supabase-js'

export const ombudsSupabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: 'cyrix.ombuds', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})
