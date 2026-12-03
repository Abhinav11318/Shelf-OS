// Production build values. On Vercel these are written at build time by
// scripts/set-env.mjs from SHELFOS_* environment variables. Only PUBLIC values
// belong here (API base URL, Supabase URL and publishable/anon key).
export const environment = {
  production: true,
  demoMode: false,
  apiBaseUrl: '/api/v1',
  supabaseUrl: '',
  supabasePublishableKey: ''
};
