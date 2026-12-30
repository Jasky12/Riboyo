import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../domain/errors.ts';

export const notFound: RequestHandler = (_request, _response, next) => {
  next(new AppError('NOT_FOUND', 404, 'Route not found'));
};

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.status).json({
      error: { code: error.code, message: error.message, details: error.details ?? null },
    });
    return;
  }

  if (typeof error === 'object' && error !== null && 'status' in error && (error as { status?: unknown }).status === 413) {
    response.status(413).json({ error: { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large', details: null } });
    return;
  }

  console.error(error instanceof Error ? error.message : 'Unhandled request error');
  response.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error', details: null },
  });
};
