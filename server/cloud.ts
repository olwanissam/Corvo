import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * The cloud database: the Supabase project the expense tracker also uses.
 * The assistant signs in as the user, so row level security applies to it
 * exactly as it does to the user's own apps.
 *
 * Needs the project URL and anon key, plus SUPABASE_EMAIL and SUPABASE_PASSWORD.
 * Without them everything stays in local files and finances are unavailable.
 */

/** Each setting, with the names it may go by; the VITE_ ones are what the expense tracker's own .env uses. */
const SETTINGS = {
  url: ['SUPABASE_URL', 'VITE_SUPABASE_URL'],
  key: ['SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY'],
  email: ['SUPABASE_EMAIL'],
  password: ['SUPABASE_PASSWORD'],
} as const;

const setting = (which: keyof typeof SETTINGS) =>
  SETTINGS[which].map((name) => process.env[name]).find(Boolean);

export type Cloud = SupabaseClient;

/** The settings still to be filled in, by their preferred names. */
export const missingCloudSettings = () =>
  (Object.keys(SETTINGS) as (keyof typeof SETTINGS)[]).filter((which) => !setting(which)).map((which) => SETTINGS[which][0]);
export const cloudConfigured = () => missingCloudSettings().length === 0;

let signedIn: Promise<Cloud> | undefined;

/** The signed-in client, or null when the cloud is not configured. Throws if signing in fails. */
export function cloud(): Promise<Cloud | null> {
  if (!cloudConfigured()) return Promise.resolve(null);
  signedIn ??= signIn().catch((error) => {
    /* Let the next call try again, for example once the network is back. */
    signedIn = undefined;
    throw error;
  });
  return signedIn;
}

async function signIn(): Promise<Cloud> {
  const client = createClient(setting('url')!, setting('key')!, {
    auth: { persistSession: false, autoRefreshToken: true },
  });
  const { error } = await client.auth.signInWithPassword({
    email: setting('email')!,
    password: setting('password')!,
  });
  if (error) throw new Error(`Could not sign in to Supabase: ${error.message}`);
  console.log('[cloud] signed in to Supabase');
  return client;
}

/** Unwrap a Supabase response: the data, or a thrown error with its message. */
export function check<T>(response: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (response.error) throw new Error(response.error.message);
  return (response.data ?? []) as NonNullable<T>;
}
