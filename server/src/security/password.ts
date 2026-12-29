import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { AppError } from '../domain/errors.ts';

const SCRYPT_VERSION = 2;
const SCRYPT_N = 131_072;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
export const PASSWORD_DERIVATION_LIMIT = 2;
const MAX_WAITING = 8;
const WAIT_MS = 10_000;
let active = 0;
const waiting = new Set<() => void>();
const busy = () => new AppError('AUTH_RATE_LIMITED', 429, 'Authentication busy. Try again later');

function acquire(): Promise<void> {
  if (active < PASSWORD_DERIVATION_LIMIT) {
    active++;
    return Promise.resolve();
  }
  if (waiting.size >= MAX_WAITING) return Promise.reject(busy());
  return new Promise((resolve, reject) => {
    const resume = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      if (waiting.delete(resume)) reject(busy());
    }, WAIT_MS);
    waiting.add(resume);
  });
}

async function derive(password: string, salt: Buffer, N: number): Promise<Buffer> {
  await acquire();
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, KEY_LENGTH, { N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
        (error, key) => error ? reject(error) : resolve(key));
    });
  } finally {
    // Transfer the slot directly. An in-flight native job owns it until its callback.
    const next = waiting.values().next().value;
    if (next) {
      waiting.delete(next);
      next();
    } else active--;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT_N);
  return ['scrypt', 'v' + SCRYPT_VERSION, SCRYPT_N, SCRYPT_R, SCRYPT_P,
    salt.toString('base64url'), key.toString('base64url')].join('$');
}

function parseHash(encoded: string) {
  const fields = encoded.split('$');
  const legacy = fields.length === 6;
  const prefix = legacy ? 'scrypt$16384$8$1' : 'scrypt$v2$131072$8$1';
  if (fields.slice(0, -2).join('$') !== prefix) return null;
  const salt = fields.at(-2)!;
  const key = fields.at(-1)!;
  if (!/^[\w-]{22}$/.test(salt) || !/^[\w-]{86}$/.test(key)) return null;
  return { legacy, salt: Buffer.from(salt, 'base64url'), key: Buffer.from(key, 'base64url') };
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parsed = parseHash(encoded);
  if (!parsed) return false;
  const actual = await derive(password, parsed.salt, parsed.legacy ? 16_384 : SCRYPT_N);
  return timingSafeEqual(parsed.key, actual);
}

export function needsPasswordRehash(encoded: string): boolean {
  return parseHash(encoded)?.legacy ?? true;
}

export function validatePassword(password: string): void { if(typeof password!=='string'||password.length<12||password.length>128) throw new AppError('INVALID_FIELD',400,'password must contain between 12 and 128 characters',{field:'password'}); }
