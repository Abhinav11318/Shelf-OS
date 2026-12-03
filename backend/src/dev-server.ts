// Local/long-running entrypoint: `npm run dev` or `npm start`.
import { createApp } from './create-app.js';
import { getConfig } from './config.js';
import { closePool, getPool } from './db.js';

const cfg = getConfig();
const app = createApp({ cfg, sql: getPool(cfg) });
const server = app.listen(cfg.PORT, () => {
  console.log(JSON.stringify({ level: 'info', msg: 'listening', port: cfg.PORT, env: cfg.APP_ENV, demoMode: cfg.DEMO_MODE }));
});

const shutdown = () => {
  server.close(() => void closePool().finally(() => process.exit(0)));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
