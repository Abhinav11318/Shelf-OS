import cors from 'cors';
import express, { type Express } from 'express';
import * as helmetModule from 'helmet';
import type { HelmetOptions } from 'helmet';
import { createIdentityAdapter, type IdentityAdapter } from './auth/identity.js';
import type { AppConfig } from './config.js';
import type { Sql } from './db.js';
import { AppError } from './errors.js';
import { createLogger, errorHandler, requestContext } from './middleware/core.js';
import { apiRouter } from './routes/api.js';

// helmet ships separate ESM/CJS typings; Vercel's builder may resolve either, so take the
// callable default whichever shape the module arrives in.
type HelmetFn = (options?: Readonly<HelmetOptions>) => express.RequestHandler;
const helmet: HelmetFn =
  typeof (helmetModule as { default?: unknown }).default === 'function'
    ? ((helmetModule as { default?: unknown }).default as HelmetFn)
    : (helmetModule as unknown as HelmetFn);

export interface AppDeps {
  cfg: AppConfig;
  sql: Sql;
  identity?: IdentityAdapter;
}

function originAllowed(cfg: AppConfig, origin: string): boolean {
  if (cfg.CORS_ALLOWED_ORIGINS.includes(origin)) return true;
  // Approved preview origins, e.g. ^https://shelfos-[a-z0-9-]+-abhinav-ee7b\.vercel\.app$
  return cfg.CORS_ALLOWED_ORIGIN_PATTERNS.some((p) => {
    try {
      return new RegExp(p).test(origin);
    } catch {
      return false;
    }
  });
}

export function createApp({ cfg, sql, identity }: AppDeps): Express {
  const log = createLogger(cfg.LOG_LEVEL);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.isProductionLike ? 1 : false);
  app.set('etag', false);

  app.use(requestContext(log));
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
      strictTransportSecurity: cfg.isProductionLike ? { maxAge: 63072000, includeSubDomains: true } : false
    })
  );
  app.use((_req, res, next) => {
    // Private user data must never be cached by a CDN (PRD §9.2).
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true); // same-origin / server-to-server
        cb(null, originAllowed(cfg, origin));
      },
      credentials: false, // bearer tokens, not cookies; no wildcard credential policy
      methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id', ...(cfg.DEMO_MODE ? ['X-Demo-User-Id'] : [])],
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
      maxAge: 600
    })
  );
  app.use(express.json({ limit: '16kb', strict: true, type: 'application/json' }));
  app.use('/api/v1', apiRouter(cfg, sql, identity ?? createIdentityAdapter(cfg)));
  app.use((_req, _res, next) => next(new AppError('NOT_FOUND', 'Route not found.')));
  app.use(errorHandler(log));
  return app;
}
