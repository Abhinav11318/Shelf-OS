import postgres from 'postgres';

export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  } catch {
    return false;
  }
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required environment variable ${name}`);
    process.exit(2);
  }
  return v;
}

export function connect(url: string) {
  const local = isLocalUrl(url);
  return postgres(url, {
    max: 1,
    prepare: false,
    ssl: local ? false : { rejectUnauthorized: true, ...(process.env.DB_CA_CERT ? { ca: process.env.DB_CA_CERT.replace(/\\n/g, '\n') } : {}) },
    onnotice: () => undefined,
    connection: { application_name: 'shelfos-ops', TimeZone: 'UTC' }
  });
}

/** Development/test guard: refuses anything that could touch production data. */
export function assertDevOrTestDatabase(url: string): void {
  const env = process.env.APP_ENV ?? 'development';
  if (!['development', 'test'].includes(env)) {
    console.error(`Refusing: APP_ENV=${env}. This operation is only allowed in development/test.`);
    process.exit(3);
  }
  if (!isLocalUrl(url)) {
    console.error('Refusing: database host is not local. Reset/demo seed never runs against hosted databases.');
    process.exit(3);
  }
}

export function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}
