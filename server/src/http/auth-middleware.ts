import type { RequestHandler } from 'express';
import { AppError } from '../domain/errors.ts';
import { isAllowedHost, isAllowedOrigin } from './origins.ts';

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
    if (!isAllowedOrigin(origin)) {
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
  const privateHost = isAllowedHost(host);
  if (process.env['NODE_ENV'] === 'production' || technicalHeader !== '1' || !privateHost) {
    next(new AppError('TECHNICAL_ENDPOINT_DENIED', 404, 'Technical verification endpoint not available'));
    return;
  }
  next();
};
