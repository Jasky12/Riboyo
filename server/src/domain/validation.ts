import { AppError } from './errors.ts';

export function assertRecord(value: unknown, message = 'Request body must be an object'): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AppError('INVALID_BODY', 400, message);
  }
}

export function requiredText(value: unknown, field: string, maxLength = 120): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError('INVALID_FIELD', 400, `${field} is required`, { field });
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new AppError('INVALID_FIELD', 400, `${field} is too long`, { field, maxLength });
  }
  return normalized;
}
