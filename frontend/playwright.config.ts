import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run the real Express API (local demo mode, local Postgres) and the
// Angular dev build. globalSetup resets the local dev database to the fictional seed.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: 'http://localhost:4200', trace: 'off' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } }, grep: /@responsive/ },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 780 } }, grep: /@responsive/ }
  ],
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../backend',
      url: 'http://localhost:3000/api/v1/health',
      reuseExistingServer: true,
      env: {
        APP_ENV: 'development', DEMO_MODE: 'true', DB_SSL: 'disable', RATE_LIMIT_DISABLED: 'true', LOG_LEVEL: 'warn',
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://shelfos_app:shelfos_app_local@localhost:5432/shelfos_dev',
        CORS_ALLOWED_ORIGINS: 'http://localhost:4200'
      }
    },
    { command: 'npx ng serve --port 4200', url: 'http://localhost:4200', reuseExistingServer: true, timeout: 120_000 }
  ]
});
