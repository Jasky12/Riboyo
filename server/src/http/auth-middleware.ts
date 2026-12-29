import type { RequestHandler } from 'express';
import { AppError } from '../domain/errors.ts';

const PRIVATE_HOST = /^(localhost|127\.0\.0\.1|10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.(?:\d{1,3}\.)\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.(?:\d{1,3}\.)\d{1,3})$/;

export const requestOriginGuard: RequestHandler = (request, _response, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    next();
    return;
  }
  const origin = request.headers.origin;
  if (!origin) {
    // Unit-test MemoryStore requests do not model a browser origin. Persistent
    // authentication requests must carry Origin so cookie-authenticated writes
    // cannot be forged by a cross-site form or opaque client.
    if (!request.app.locals.testMemory) {
      next(new AppError('CSRF_ORIGIN_DENIED', 403, 'An Origin header is required for state-changing requests'));
      return;
    }
    next();
    return;
  }
  try {
    const url = new URL(origin);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !PRIVATE_HOST.test(url.hostname)) {
      next(new AppError('CSRF_ORIGIN_DENIED', 403, 'The request origin is not allowed'));
      return;
    }
    next();
  } catch {
    next(new AppError('CSRF_ORIGIN_DENIED', 403, 'The request origin is not allowed'));
  }
};

/** Development-only verification endpoints are never part of the public API surface. */
export const technicalOnlyGuard: RequestHandler = (request, _response, next) => {
  const technicalHeader = request.headers['x-riboyo-technical'];
  const host = request.hostname;
  const privateHost = PRIVATE_HOST.test(host) || host === '::1';
  if (process.env['NODE_ENV'] === 'production' || technicalHeader !== '1' || !privateHost) {
    next(new AppError('TECHNICAL_ENDPOINT_DENIED', 404, 'Technical verification endpoint not available'));
    return;
  }
  next();
};
