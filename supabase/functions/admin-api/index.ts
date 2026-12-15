import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleStaffRequest } from './handler.ts';

function getPublishableKey(): string {
  let pubKey = '';
  try {
    const parsed = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
    pubKey = parsed?.default ?? '';
  } catch {
    pubKey = '';
  }
  return pubKey || (Deno.env.get('SUPABASE_ANON_KEY') ?? '');
}

function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  let secretKey = '';
  try {
    const parsed = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    secretKey = parsed?.default ?? '';
  } catch {
    secretKey = '';
  }
  secretKey = secretKey || (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  if (!url || !secretKey) {
    throw new Error('Missing Supabase backend credentials');
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

Deno.serve(req => handleStaffRequest(req, getAdminClient, Deno.env.get('SUPABASE_URL') ?? '', getPublishableKey(), key => Deno.env.get(key)));
