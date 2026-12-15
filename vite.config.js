import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['SUPABASE_', 'VITE_']);
  if (env.VITE_ADMIN_BACKEND !== 'supabase-node') return {};

  // The Node staff API and the browser must authenticate against the same project.
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!env.SUPABASE_URL?.trim() || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    throw new Error('The supabase-node build requires SUPABASE_URL and a Supabase publishable key in SUPABASE_PUBLISHABLE_KEY.');
  }
  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.SUPABASE_URL.trim()),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key),
    },
  };
});
