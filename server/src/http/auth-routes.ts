import { execute } from './execute.ts';
import { Router } from 'express';
import type { Request } from 'express';
import { AuthService } from '../application/auth.service.ts';
import { AppError } from '../domain/errors.ts';
import {
  clearHttpOnlyCookie,
  RECOVERY_COOKIE,
  readCookie,
  SESSION_COOKIE,
  setHttpOnlyCookie,
} from './cookies.ts';

const SESSION_MAX_AGE = 8 * 60 * 60;
const RECOVERY_MAX_AGE = 15 * 60;

export function createAuthRouter(service: AuthService): Router {
  const router = Router();

  router.post('/auth/register', async (request, response) => {
    const result = await execute(request, 'registerOwner', () => service.registerOwner(request.body));
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.status(201).json({ authenticated: true, verification: 'simulated', profile: result.profile });
  });

  router.post('/auth/login', async (request, response) => {
    const result = await execute(request, 'login', () =>
      service.login(request.body, request.ip ?? 'unknown'),
    );
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.json({ authenticated: true, profile: result.profile });
  });

  router.get('/auth/me', async (request, response) => {
    const profile = await execute(request, 'getProfile', () =>
      service.getProfile(readCookie(request, SESSION_COOKIE)),
    );
    if (!profile) {
      response.json({ authenticated: false, profile: null });
      return;
    }
    response.json({ authenticated: true, profile });
  });

  router.post('/auth/logout', async (request, response) => {
    await execute(request, 'logout', () => service.logout(readCookie(request, SESSION_COOKIE)));
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    response.json({ authenticated: false });
  });

  router.post('/auth/recovery/request', async (request, response) => {
    const result = await execute(request, 'requestRecovery', () => service.requestRecovery(request.body));
    if (result.recoveryCookie)
      setHttpOnlyCookie(response, RECOVERY_COOKIE, result.recoveryCookie, RECOVERY_MAX_AGE);
    response.json({ accepted: result.accepted });
  });

  router.post('/auth/recovery/confirm', async (request, response) => {
    await execute(request, 'confirmRecovery', () =>
      service.confirmRecovery(readCookie(request, RECOVERY_COOKIE), request.body),
    );
    clearHttpOnlyCookie(response, RECOVERY_COOKIE);
    response.json({ accepted: true });
  });

  router.patch('/auth/profile', async (request, response) => {
    const profile = await execute(request, 'updateProfile', () =>
      service.updateProfile(readCookie(request, SESSION_COOKIE), request.body),
    );
    response.json({ authenticated: true, profile });
  });

  router.post('/auth/change-password', async (request, response) => {
    const result = await execute(request, 'changePassword', () =>
      service.changePassword(readCookie(request, SESSION_COOKIE), request.body),
    );
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.json({ authenticated: true, profile: result.profile });
  });

  router.patch('/auth/session/branch', async (request, response) => {
    const profile = await execute(request, 'switchBranch', () =>
      service.switchBranch(readCookie(request, SESSION_COOKIE), request.body?.branchId),
    );
    response.json({ authenticated: true, profile });
  });

  router.get('/auth/users', async (request, response) => {
    response.json({
      users: await execute(request, 'listUsers', () =>
        service.listUsers(readCookie(request, SESSION_COOKIE)),
      ),
    });
  });

  router.get('/auth/users/:userId', async (request, response) => {
    response.json({
      user: await execute(request, 'getUser', () =>
        service.getUser(readCookie(request, SESSION_COOKIE), request.params['userId']),
      ),
    });
  });

  router.post('/auth/roles', async (request, response) => {
    response
      .status(201)
      .json({
        assignment: await execute(request, 'assignRole', () =>
          service.assignRole(readCookie(request, SESSION_COOKIE), request.body),
        ),
      });
  });

  router.delete('/auth/roles/:assignmentId', async (request, response) => {
    await execute(request, 'revokeRole', () =>
      service.revokeRole(readCookie(request, SESSION_COOKIE), request.params['assignmentId']),
    );
    response.status(204).send();
  });

  return router;
}

export function requireRequestToken(request: Request): string {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) throw new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');
  return token;
}
