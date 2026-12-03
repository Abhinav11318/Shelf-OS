// Test defaults: a LOCAL test database, the least-privilege app role, demo identity.
process.env.APP_ENV ??= 'test';
process.env.DATABASE_URL ??= 'postgres://shelfos_app:shelfos_app_local@localhost:5432/shelfos_test';
process.env.ADMIN_DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/shelfos_test';
process.env.DB_SSL ??= 'disable';
process.env.DB_POOL_MAX ??= '8';
process.env.DEMO_MODE ??= 'true';
process.env.RATE_LIMIT_DISABLED ??= 'true';
process.env.LOG_LEVEL ??= 'silent';
process.env.CORS_ALLOWED_ORIGINS ??= 'http://localhost:4200';
