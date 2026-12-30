const LOCAL_DEFAULTS = [
  'http://localhost',
  'http://127.0.0.1',
  'http://[::1]',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:54624',
];

export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const configured = (env['RIBOYO_ALLOWED_ORIGINS'] ?? '')
    .split(',').map((value) => value.trim()).filter(Boolean);
  if (env['NODE_ENV'] === 'production') return new Set(configured);
  return new Set(configured.length ? configured : LOCAL_DEFAULTS);
}

export function isAllowedOrigin(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && allowedOrigins(env).has(origin);
  } catch {
    return false;
  }
}

export function isAllowedHost(host: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return [...allowedOrigins(env)].some((origin) => {
    try { return new URL(origin).hostname === host; } catch { return false; }
  });
}
