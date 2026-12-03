// Vercel entrypoint: Vercel detects an Express app exported as default from src/index.ts
// and runs it as a single Vercel Function. The pool is module-scoped so warm
// invocations reuse connections (PRD §5).
import express from 'express';
import { createApp } from './create-app.js';
import { getConfig } from './config.js';
import { getPool } from './db.js';

const cfg = getConfig();
const app: express.Express = createApp({ cfg, sql: getPool(cfg) });

export default app;
