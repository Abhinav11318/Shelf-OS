import { execSync } from 'node:child_process';

export default function globalSetup() {
  execSync('npm run -s seed -- --reset', {
    cwd: '../scripts',
    stdio: 'inherit',
    env: { ...process.env, APP_ENV: 'development', DATABASE_URL: process.env.E2E_ADMIN_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/shelfos_dev' }
  });
}
