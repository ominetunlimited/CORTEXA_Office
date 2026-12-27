/* Supabase client. Only the project URL and the publishable key are ever
   read here, and both are public by design: every table is protected by
   Row Level Security and every privileged action is a SECURITY DEFINER RPC
   that checks the caller. Never import a service-role key into the browser. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO_MODE } from './config';
import './recovery'; // must read the address bar before any client is created

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();

/** Both public values are present. */
export const BACKEND_CONFIGURED = !!url && !!key;

/** Real accounts are used only when configured AND the demo shortcuts are switched off.
    With VITE_DEMO_MODE unset the app behaves exactly as before. */
export const BACKEND_MODE = BACKEND_CONFIGURED && !DEMO_MODE;

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!BACKEND_CONFIGURED) throw new Error('The secure backend is not configured for this deployment.');
  if (!client) {
    client = createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
  }
  return client;
}

/** A separate, non-persistent client used only to re-check a password on the lock screen.
    It never touches the stored session and is signed out locally straight away. */
export function throwawayClient(): SupabaseClient {
  if (!BACKEND_CONFIGURED) throw new Error('The secure backend is not configured for this deployment.');
  return createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `cortexa-unlock-${Math.random().toString(36).slice(2)}` },
  });
}
