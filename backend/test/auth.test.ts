import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { RejectDemoHeaders, SupabaseJwtAdapter } from '../src/auth/identity.js';
import { loadConfig } from '../src/config.js';
import { admin, cfg, LIBRARIAN_ID, MEMBER_BEN_ID, MEMBER_CHLOE_ID, sql, useFreshDb } from './helpers.js';

useFreshDb();

const SUPABASE_URL = 'https://proj.supabase.co';
const ISS = `${SUPABASE_URL}/auth/v1`;
let privateKey: CryptoKey;
let prodApp: express.Express;

async function token(claims: Record<string, unknown> = {}, opts: { exp?: string | number; iss?: string; aud?: string; key?: CryptoKey } = {}) {
  return new SignJWT({ role: 'authenticated', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject((claims.sub as string) ?? MEMBER_CHLOE_ID)
    .setIssuer(opts.iss ?? ISS)
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '10m')
    .sign(opts.key ?? privateKey);
}

beforeAll(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  privateKey = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'ES256' };
  const identity = new RejectDemoHeaders(
    new SupabaseJwtAdapter({ SUPABASE_URL, SUPABASE_JWT_AUDIENCE: 'authenticated', SUPABASE_JWT_SECRET: 'hs-secret-for-tests-only-32-bytes!!' },
      createLocalJWKSet({ keys: [jwk] }))
  );
  const prodCfg = { ...cfg, DEMO_MODE: false, APP_ENV: 'production' as const, isProductionLike: true, CORS_ALLOWED_ORIGINS: ['https://shelfos.vercel.app'] };
  prodApp = createApp({ cfg: prodCfg, sql, identity });
});

describe('QA-01 / QA-02 authentication & RBAC (production adapter)', () => {
  it('valid token for an active profile -> /me returns server role', async () => {
    const res = await request(prodApp).get('/api/v1/me').set('Authorization', `Bearer ${await token({ user_role: 'librarian' })}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: MEMBER_CHLOE_ID, role: 'member' }); // claims cannot forge role
  });

  it('missing / malformed / expired / wrong issuer / wrong audience / wrong key -> 401', async () => {
    const other = (await generateKeyPair('ES256')).privateKey;
    const cases = [
      undefined,
      'Bearer not-a-jwt',
      `Bearer ${await token({}, { exp: Math.floor(Date.now() / 1000) - 60 })}`,
      `Bearer ${await token({}, { iss: 'https://evil.example/auth/v1' })}`,
      `Bearer ${await token({}, { aud: 'anon' })}`,
      `Bearer ${await token({}, { key: other })}`
    ];
    for (const auth of cases) {
      const r = request(prodApp).get('/api/v1/me');
      const res = await (auth ? r.set('Authorization', auth) : r);
      expect(res.status, String(auth).slice(0, 30)).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('accepts legacy HS256 tokens signed with the project secret', async () => {
    const t = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(MEMBER_BEN_ID).setIssuer(ISS)
      .setAudience('authenticated').setExpirationTime('5m').sign(new TextEncoder().encode('hs-secret-for-tests-only-32-bytes!!'));
    expect((await request(prodApp).get('/api/v1/me').set('Authorization', `Bearer ${t}`)).status).toBe(200);
  });

  it('valid identity without a profile, or an inactive profile -> 403', async () => {
    const unknown = await token({ sub: crypto.randomUUID() });
    expect((await request(prodApp).get('/api/v1/me').set('Authorization', `Bearer ${unknown}`)).status).toBe(403);
    await admin`update shelfos.profiles set is_active = false where id = ${MEMBER_BEN_ID}`;
    const inactive = await token({ sub: MEMBER_BEN_ID });
    const res = await request(prodApp).get('/api/v1/books').set('Authorization', `Bearer ${inactive}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('production refuses demo identity headers and has no demo routes', async () => {
    const res = await request(prodApp).get('/api/v1/me').set('X-Demo-User-Id', LIBRARIAN_ID);
    expect(res.status).toBe(401);
    const withBoth = await request(prodApp).get('/api/v1/me')
      .set('Authorization', `Bearer ${await token()}`).set('X-Demo-User-Id', LIBRARIAN_ID);
    expect(withBoth.status).toBe(401);
    expect((await request(prodApp).get('/api/v1/demo/users')).status).toBe(401);
  });

  it('member token cannot call librarian mutations', async () => {
    const res = await request(prodApp).post('/api/v1/books').set('Authorization', `Bearer ${await token()}`)
      .send({ title: 'x', author: 'y', totalCopies: 1 });
    expect(res.status).toBe(403);
  });
});

describe('config guards', () => {
  const base = { DATABASE_URL: 'postgres://u:p@localhost/db', SUPABASE_URL, CORS_ALLOWED_ORIGINS: 'https://a.vercel.app' };
  it('DEMO_MODE is impossible in production/preview and against hosted databases', () => {
    expect(() => loadConfig({ ...base, APP_ENV: 'production', DEMO_MODE: 'true' })).toThrow(/DEMO_MODE/);
    expect(() => loadConfig({ ...base, APP_ENV: 'preview', DEMO_MODE: 'true' })).toThrow(/DEMO_MODE/);
    expect(() => loadConfig({ ...base, DATABASE_URL: 'postgres://u:p@db.supabase.co/db', APP_ENV: 'development', DEMO_MODE: 'true' }))
      .toThrow(/local database/);
  });
  it('production requires TLS, Supabase URL and an explicit non-wildcard CORS allowlist', () => {
    expect(() => loadConfig({ ...base, APP_ENV: 'production', DB_SSL: 'disable' })).toThrow(/DB_SSL/);
    expect(() => loadConfig({ ...base, APP_ENV: 'production', SUPABASE_URL: undefined })).toThrow(/SUPABASE_URL/);
    expect(() => loadConfig({ ...base, APP_ENV: 'production', CORS_ALLOWED_ORIGINS: '*' })).toThrow(/Wildcard/);
    expect(() => loadConfig({ ...base, APP_ENV: 'production', CORS_ALLOWED_ORIGINS: '' })).toThrow(/CORS/);
    expect(loadConfig({ ...base, APP_ENV: 'production' }).isProductionLike).toBe(true);
  });
});
