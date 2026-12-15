import { Router } from 'express';
import type { Request } from 'express';
import { AuthService } from '../application/auth.service.ts';
import { AppError } from '../domain/errors.ts';
import { clearHttpOnlyCookie, RECOVERY_COOKIE, readCookie, SESSION_COOKIE, setHttpOnlyCookie } from './cookies.ts';

const SESSION_MAX_AGE = 8 * 60 * 60;
const RECOVERY_MAX_AGE = 15 * 60;

export function createAuthRouter(service: AuthService): Router {
  const router = Router();

  router.post('/auth/register', (request, response) => {
    const result = service.registerOwner(request.body);
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.status(201).json({ authenticated: true, verification: 'simulated', profile: result.profile });
  });

  router.post('/auth/login', (request, response) => {
    const result = service.login(request.body, request.ip ?? 'unknown');
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.json({ authenticated: true, profile: result.profile });
  });

  router.get('/auth/me', (request, response) => {
    const profile = service.getProfile(readCookie(request, SESSION_COOKIE));
    if (!profile) {
      response.json({ authenticated: false, profile: null });
      return;
    }
    response.json({ authenticated: true, profile });
  });

  router.post('/auth/logout', (request, response) => {
    service.logout(readCookie(request, SESSION_COOKIE));
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    response.json({ authenticated: false });
  });

  router.post('/auth/recovery/request', (request, response) => {
    const result = service.requestRecovery(request.body);
    if (result.recoveryCookie) setHttpOnlyCookie(response, RECOVERY_COOKIE, result.recoveryCookie, RECOVERY_MAX_AGE);
    response.json({ accepted: result.accepted, code: 'RECOVERY_REQUEST_ACCEPTED' });
  });

  router.post('/auth/recovery/confirm', (request, response) => {
    service.confirmRecovery(readCookie(request, RECOVERY_COOKIE), request.body);
    clearHttpOnlyCookie(response, RECOVERY_COOKIE);
    response.json({ accepted: true, code: 'RECOVERY_COMPLETED' });
  });

  router.patch('/auth/profile', (request, response) => {
    const profile = service.updateProfile(readCookie(request, SESSION_COOKIE), request.body);
    response.json({ authenticated: true, profile });
  });

  router.post('/auth/change-password', (request, response) => {
    const result = service.changePassword(readCookie(request, SESSION_COOKIE), request.body);
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.json({ authenticated: true, profile: result.profile });
  });

  router.patch('/auth/session/branch', (request, response) => {
    const profile = service.switchBranch(readCookie(request, SESSION_COOKIE), request.body?.branchId);
    response.json({ authenticated: true, profile });
  });

  router.get('/auth/users', (request, response) => {
    response.json({ users: service.listUsers(readCookie(request, SESSION_COOKIE)) });
  });

  router.get('/auth/users/:userId', (request, response) => {
    response.json({ user: service.getUser(readCookie(request, SESSION_COOKIE), request.params['userId']) });
  });

  router.post('/auth/roles', (request, response) => {
    response.status(201).json({ assignment: service.assignRole(readCookie(request, SESSION_COOKIE), request.body) });
  });

  router.delete('/auth/roles/:assignmentId', (request, response) => {
    service.revokeRole(readCookie(request, SESSION_COOKIE), request.params['assignmentId']);
    response.status(204).send();
  });

  return router;
}

export function requireRequestToken(request: Request): string {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) throw new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');
  return token;
}
