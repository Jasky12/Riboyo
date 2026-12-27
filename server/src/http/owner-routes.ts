import { execute } from './execute.ts';
import { Router } from 'express';
import { OwnerManagementService } from '../application/owner-management.service.ts';
import { readCookie, SESSION_COOKIE, clearHttpOnlyCookie, setHttpOnlyCookie } from './cookies.ts';

const SESSION_MAX_AGE = 8 * 60 * 60;

export function createOwnerRouter(service: OwnerManagementService): Router {
  const router = Router();

  router.get('/owner/dashboard', async (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(
      await execute(request, 'dashboard', () =>
        service.dashboard(readCookie(request, SESSION_COOKIE), branchId),
      ),
    );
  });

  router.patch('/owner/company', async (request, response) => {
    response.json({
      company: await execute(request, 'updateCompany', () =>
        service.updateCompany(readCookie(request, SESSION_COOKIE), request.body),
      ),
    });
  });

  router.post('/owner/branches', async (request, response) => {
    response
      .status(201)
      .json({
        branch: await execute(request, 'createBranch', () =>
          service.createBranch(readCookie(request, SESSION_COOKIE), request.body),
        ),
      });
  });

  router.patch('/owner/branches/:branchId', async (request, response) => {
    response.json({
      branch: await execute(request, 'updateBranch', () =>
        service.updateBranch(readCookie(request, SESSION_COOKIE), request.params['branchId'], request.body),
      ),
    });
  });

  router.post('/owner/invitations', async (request, response) => {
    response
      .status(201)
      .json({
        invitation: await execute(request, 'createInvitation', () =>
          service.createInvitation(readCookie(request, SESSION_COOKIE), request.body),
        ),
      });
  });

  router.delete('/owner/invitations/:invitationId', async (request, response) => {
    await execute(request, 'revokeInvitation', () =>
      service.revokeInvitation(readCookie(request, SESSION_COOKIE), request.params['invitationId']),
    );
    response.status(204).send();
  });

  router.post('/owner/invitations/accept', async (request, response) => {
    const result = await execute(request, 'acceptInvitation', () => service.acceptInvitation(request.body));
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.status(201).json({ authenticated: true, profile: result.profile });
  });

  router.patch('/owner/staff/:userId/assignments', async (request, response) => {
    response.json({
      staff: await execute(request, 'setStaffAssignments', () =>
        service.setStaffAssignments(
          readCookie(request, SESSION_COOKIE),
          request.params['userId'],
          request.body,
        ),
      ),
    });
  });

  router.patch('/owner/staff/:userId/status', async (request, response) => {
    response.json({
      user: await execute(request, 'setStaffStatus', () =>
        service.setStaffStatus(
          readCookie(request, SESSION_COOKIE),
          request.params['userId'],
          request.body?.status,
        ),
      ),
    });
  });

  return router;
}
