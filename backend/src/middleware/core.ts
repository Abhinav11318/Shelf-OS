import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { Sql } from '../db.js';
import type { Profile, Role } from '../domain.js';
import { AppError } from '../errors.js';
import type { IdentityAdapter } from '../auth/identity.js';
import { findProfileById } from '../repositories/profiles.repo.js';

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
    actor?: Profile;
  }
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 } as const;

export function createLogger(level: AppConfig['LOG_LEVEL']) {
  const min = LEVELS[level];
  const emit = (lvl: keyof typeof LEVELS, msg: string, fields: Record<string, unknown> = {}) => {
    if (LEVELS[lvl] < min) return;
    // Structured, sanitized: never tokens, OTPs, emails or request bodies.
    const line = JSON.stringify({ level: lvl, time: new Date().toISOString(), msg, ...fields });
    (lvl === 'error' ? console.error : console.log)(line);
  };
  return {
    debug: (m: string, f?: Record<string, unknown>) => emit('debug', m, f),
    info: (m: string, f?: Record<string, unknown>) => emit('info', m, f),
    warn: (m: string, f?: Record<string, unknown>) => emit('warn', m, f),
    error: (m: string, f?: Record<string, unknown>) => emit('error', m, f)
  };
}
export type Logger = ReturnType<typeof createLogger>;

const REQ_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/** Request ID + access log: status, route, duration (PRD §9.3). */
export function requestContext(log: Logger) {
  return (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.get('x-request-id');
    req.requestId = incoming && REQ_ID_RE.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      log.info('request', {
        requestId: req.requestId,
        method: req.method,
        route: req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path.replace(/[0-9a-f-]{36}/gi, ':id'),
        status: res.statusCode,
        durationMs: Number((process.hrtime.bigint() - start) / 1_000_000n),
        role: req.actor?.role
      });
    });
    next();
  };
}

/**
 * Verifies identity, then loads the ACTIVE profile from the database on every protected
 * request (PRD §2.2). A valid identity without an active profile receives 403.
 */
export function authenticate(adapter: IdentityAdapter, sql: Sql) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const identity = await adapter.verify(req);
      const profile = await findProfileById(sql, identity.userId);
      if (!profile || !profile.isActive) {
        throw new AppError('FORBIDDEN', 'Your account is not authorized to use this library.');
      }
      req.actor = profile;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.actor) return next(new AppError('UNAUTHENTICATED'));
    if (!roles.includes(req.actor.role)) return next(new AppError('FORBIDDEN'));
    next();
  };
}

export function actorOf(req: Request): Profile {
  if (!req.actor) throw new AppError('UNAUTHENTICATED');
  return req.actor;
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new AppError(
      'INVALID_INPUT',
      'Some fields are invalid.',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    );
  }
  return r.data;
}

export const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

/**
 * Durable fixed-window rate limiter backed by Postgres, so limits hold across
 * serverless instances (PRD §9.3).
 */
export function rateLimit(sql: Sql, opts: { name: string; windowSeconds: number; max: number; disabled?: boolean }) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (opts.disabled) return next();
    try {
      const who = req.actor?.id ?? req.ip ?? 'unknown';
      const key = `${opts.name}:${who}`;
      const [row] = await sql<{ hits: number; window_start: Date }[]>`
        insert into shelfos.rate_limits (key, window_start, hits)
        values (${key}, to_timestamp(floor(extract(epoch from now()) / ${opts.windowSeconds}) * ${opts.windowSeconds}), 1)
        on conflict (key, window_start) do update set hits = shelfos.rate_limits.hits + 1
        returning hits, window_start`;
      // Opportunistic cleanup of old windows (cheap, bounded).
      if (Math.random() < 0.02) {
        await sql`delete from shelfos.rate_limits where window_start < now() - interval '1 day'`;
      }
      if (row && row.hits > opts.max) {
        const retry = Math.max(1, Math.ceil((row.window_start.getTime() + opts.windowSeconds * 1000 - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retry));
        throw new AppError('RATE_LIMITED', undefined, undefined, retry);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

function isDbUnavailable(err: unknown): boolean {
  const e = err as { code?: string; errno?: string };
  const code = e.code ?? e.errno ?? '';
  return ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'CONNECT_TIMEOUT', '57P01', '57P03', '53300', '08006', '08001']
    .includes(code);
}

export function errorHandler(log: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let appErr: AppError;
    const e = err as { type?: string; status?: number };
    if (err instanceof AppError) appErr = err;
    else if (e?.type === 'entity.too.large') appErr = new AppError('PAYLOAD_TOO_LARGE');
    else if (e?.type === 'entity.parse.failed') appErr = new AppError('INVALID_INPUT', 'Malformed JSON body.');
    else if (isDbUnavailable(err)) appErr = new AppError('SERVICE_UNAVAILABLE');
    else appErr = new AppError('INTERNAL_ERROR');

    if (appErr.status >= 500) {
      const raw = err as { name?: string; code?: string; message?: string };
      log.error('request_failed', {
        requestId: req.requestId,
        errorName: raw?.name,
        errorCode: raw?.code,
        // Message is server-side only; never returned to the client.
        errorMessage: typeof raw?.message === 'string' ? raw.message.slice(0, 300) : undefined
      });
      if (appErr.code === 'SERVICE_UNAVAILABLE') res.setHeader('Retry-After', '5');
    }
    if (appErr.retryAfterSeconds) res.setHeader('Retry-After', String(appErr.retryAfterSeconds));
    res.status(appErr.status).json({
      error: {
        code: appErr.code,
        message: appErr.message,
        requestId: req.requestId,
        ...(appErr.details ? { details: appErr.details } : {})
      }
    });
  };
}
