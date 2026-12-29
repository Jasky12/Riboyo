import type { Request, Response } from 'express';

export const SESSION_COOKIE = 'riboyo_session';
export const RECOVERY_COOKIE = 'riboyo_recovery';

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(value.join('=')); }
      catch { return undefined; }
    }
  }
  return undefined;
}

export function setHttpOnlyCookie(response: Response, name: string, value: string, maxAgeSeconds: number): void {
  response.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; SameSite=Lax${secureAttribute()}`);
}

export function clearHttpOnlyCookie(response: Response, name: string): void {
  response.append('Set-Cookie', `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secureAttribute()}`);
}

function secureAttribute(): string {
  return process.env['NODE_ENV'] === 'production' ? '; Secure' : '';
}
