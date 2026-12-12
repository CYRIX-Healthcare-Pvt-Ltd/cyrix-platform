/**
 * The ombudsperson's own Supabase client. A separate storage key, so signing in here never replaces, reads
 * or signs out the employee session the same browser may hold for the portal, and the other way round.
 *
 * detectSessionInUrl is on for this client only: the sign-in email's link lands on /ombuds with the session in
 * the URL fragment, and this client is loaded only by that page. The portal's own client keeps it off.
 */
import { createClient } from '@supabase/supabase-js'

export const ombudsSupabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: 'cyrix.ombuds', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
