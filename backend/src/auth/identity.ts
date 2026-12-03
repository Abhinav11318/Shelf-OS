import type { Request } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';

/** A verified identity: the subject of a validated token (or a local demo user). */
export interface VerifiedIdentity {
  userId: string;
  source: 'supabase' | 'demo';
}

export interface IdentityAdapter {
  /** Returns the verified identity, or throws AppError('UNAUTHENTICATED'). */
  verify(req: Request): Promise<VerifiedIdentity>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bearer(req: Request): string {
  const h = req.get('authorization') ?? '';
  const m = /^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/.exec(h);
  if (!m?.[1]) throw new AppError('UNAUTHENTICATED');
  return m[1];
}

/**
 * Verifies Supabase Auth access tokens: signature (JWKS for asymmetric keys, or the
 * legacy HS256 secret), issuer, audience and expiry (PRD §2.2). No custom token crypto.
 */
export class SupabaseJwtAdapter implements IdentityAdapter {
  private readonly issuer: string;
  private readonly jwks?: JWTVerifyGetKey;
  private readonly secret?: Uint8Array;

  constructor(private readonly cfg: Pick<AppConfig, 'SUPABASE_URL' | 'SUPABASE_JWT_AUDIENCE' | 'SUPABASE_JWT_SECRET'>,
              jwks?: JWTVerifyGetKey) {
    if (!cfg.SUPABASE_URL) throw new Error('SUPABASE_URL is required for token verification');
    const base = cfg.SUPABASE_URL.replace(/\/+$/, '');
    this.issuer = `${base}/auth/v1`;
    if (cfg.SUPABASE_JWT_SECRET) this.secret = new TextEncoder().encode(cfg.SUPABASE_JWT_SECRET);
    this.jwks = jwks ?? createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`), {
      cooldownDuration: 30_000,
      cacheMaxAge: 10 * 60_000
    });
  }

  async verify(req: Request): Promise<VerifiedIdentity> {
    // Demo headers are never honoured by the production adapter.
    const token = bearer(req);
    const opts = {
      issuer: this.issuer,
      audience: this.cfg.SUPABASE_JWT_AUDIENCE,
      clockTolerance: 5,
      requiredClaims: ['sub', 'exp', 'iss', 'aud']
    };
    try {
      let payload;
      const alg = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8'))?.alg;
      if (alg === 'HS256') {
        if (!this.secret) throw new Error('HS256 not configured');
        ({ payload } = await jwtVerify(token, this.secret, { ...opts, algorithms: ['HS256'] }));
      } else {
        ({ payload } = await jwtVerify(token, this.jwks!, { ...opts, algorithms: ['ES256', 'RS256', 'EdDSA'] }));
      }
      if (typeof payload.sub !== 'string' || !UUID_RE.test(payload.sub)) throw new Error('bad sub');
      return { userId: payload.sub.toLowerCase(), source: 'supabase' };
    } catch {
      // Never log or echo the token.
      throw new AppError('UNAUTHENTICATED', 'Your session is invalid or has expired. Please sign in again.');
    }
  }
}

export const DEMO_HEADER = 'x-demo-user-id';

function isLoopback(req: Request): boolean {
  const ip = req.socket.remoteAddress ?? '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/**
 * Local-only assignment/demo mode (PRD §2.3): the caller picks a seeded fake user.
 * Only constructed when DEMO_MODE=true, which config refuses outside development/test
 * and against non-local databases. Requests must also come from loopback.
 */
export class DemoIdentityAdapter implements IdentityAdapter {
  constructor(private readonly opts: { requireLoopback: boolean }) {}

  async verify(req: Request): Promise<VerifiedIdentity> {
    if (this.opts.requireLoopback && !isLoopback(req)) throw new AppError('UNAUTHENTICATED');
    const id = req.get(DEMO_HEADER);
    if (!id || !UUID_RE.test(id)) throw new AppError('UNAUTHENTICATED');
    return { userId: id.toLowerCase(), source: 'demo' };
  }
}

/** Production adapter wrapper that rejects any request carrying demo identity headers. */
export class RejectDemoHeaders implements IdentityAdapter {
  constructor(private readonly inner: IdentityAdapter) {}
  async verify(req: Request): Promise<VerifiedIdentity> {
    if (req.get(DEMO_HEADER) !== undefined) throw new AppError('UNAUTHENTICATED');
    return this.inner.verify(req);
  }
}

export function createIdentityAdapter(cfg: AppConfig): IdentityAdapter {
  if (cfg.DEMO_MODE && !cfg.isProductionLike) {
    return new DemoIdentityAdapter({ requireLoopback: cfg.APP_ENV !== 'test' });
  }
  return new RejectDemoHeaders(new SupabaseJwtAdapter(cfg));
}
