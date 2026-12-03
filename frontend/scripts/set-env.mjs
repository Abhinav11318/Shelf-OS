// Writes src/environments/environment.ts from build-time environment variables (Vercel).
// Fails the production build if a required public value is missing. Never put secrets here:
// everything in this file ships to the browser.
import { writeFileSync } from 'node:fs';

const apiBaseUrl = process.env.SHELFOS_API_BASE_URL;
const supabaseUrl = process.env.SHELFOS_SUPABASE_URL;
const supabasePublishableKey = process.env.SHELFOS_SUPABASE_PUBLISHABLE_KEY;

if (!process.env.VERCEL && !process.env.SHELFOS_WRITE_ENV) {
  console.log('set-env: not on Vercel; keeping committed environment.ts');
  process.exit(0);
}
const missing = Object.entries({ SHELFOS_API_BASE_URL: apiBaseUrl, SHELFOS_SUPABASE_URL: supabaseUrl, SHELFOS_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey })
  .filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error(`set-env: missing ${missing.join(', ')}`);
  process.exit(1);
}
if (/service_role|sb_secret_/i.test(supabasePublishableKey)) {
  console.error('set-env: refusing a secret/service-role key in the browser bundle');
  process.exit(1);
}
for (const [k, v] of Object.entries({ apiBaseUrl, supabaseUrl })) {
  if (!/^https:\/\//.test(v)) { console.error(`set-env: ${k} must be https`); process.exit(1); }
}
const body = `// Generated at build time by scripts/set-env.mjs. Public values only.
export const environment = {
  production: true,
  demoMode: false,
  apiBaseUrl: ${JSON.stringify(apiBaseUrl.replace(/\/+$/, ''))},
  supabaseUrl: ${JSON.stringify(supabaseUrl.replace(/\/+$/, ''))},
  supabasePublishableKey: ${JSON.stringify(supabasePublishableKey)}
};
`;
writeFileSync(new URL('../src/environments/environment.ts', import.meta.url), body);
console.log('set-env: wrote production environment');
