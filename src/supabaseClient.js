import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabasePublishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

export const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

/**
 * Shared browser Supabase client configured from Vite environment variables.
 * Remains null when env vars are missing so builds and non-Supabase screens still run.
 */
export const supabase = supabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey)
  : null;

/** Returns the configured browser Supabase client or throws a clear configuration error. */
export function getSupabaseClient() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    );
  }
  return supabase;
}

/** Builds a public URL for a deployed Supabase Edge Function endpoint. */
export function edgeFunctionUrl(slug, path = '') {
  if (slug === 'admin-api' && import.meta.env.VITE_ADMIN_BACKEND === 'supabase-node') {
    return `/api/admin-api/${path}`;
  }
  if (!supabaseConfigured) return '';
  const base = supabaseUrl.replace(/\/$/, '');
  const cleanPath = String(path || '').replace(/^\/+/, '');
  return `${base}/functions/v1/${slug}${cleanPath ? `/${cleanPath}` : ''}`;
}

/** Returns public headers (plus optional Bearer JWT) for Supabase Edge Function requests. */
export function edgeHeaders(accessToken = '') {
  const headers = { apikey: supabasePublishableKey };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

/** Invokes a JSON Supabase Edge Function endpoint and throws { status, data, message } on non-2xx responses. */
export async function invokeEdgeJson(slug, path = '', { method = 'GET', body, accessToken, signal } = {}) {
  const url = edgeFunctionUrl(slug, path);
  if (!url) {
    const err = new Error('Supabase is not configured');
    err.status = 503;
    throw err;
  }

  const headers = edgeHeaders(accessToken);
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  });

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const err = new Error(data?.error ?? `Edge Function HTTP ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
