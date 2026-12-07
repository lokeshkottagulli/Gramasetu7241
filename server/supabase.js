import './load-env.js'
import { createClient } from '@supabase/supabase-js'

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim()
  return { url, key }
}

export function isSupabaseConfigured() {
  const { url, key } = getSupabaseEnv()
  return Boolean(url && key)
}

/**
 * Creates a stateless server-side Supabase client using the project's publishable key.
 * Optionally attaches a caller JWT so Postgres RLS applies on behalf of that user.
 */
export function createServerSupabaseClient(accessToken = '') {
  const { url, key } = getSupabaseEnv()
  if (!url || !key) {
    return null
  }

  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }

  if (accessToken) {
    options.global = {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  }

  return createClient(url, key, options)
}
