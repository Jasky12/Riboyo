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
