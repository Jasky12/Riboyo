import { Router } from 'express';
import { OwnerManagementService } from '../application/owner-management.service.ts';
import { readCookie, SESSION_COOKIE, clearHttpOnlyCookie, setHttpOnlyCookie } from './cookies.ts';

const SESSION_MAX_AGE = 8 * 60 * 60;

export function createOwnerRouter(service: OwnerManagementService): Router {
  const router = Router();

  router.get('/owner/dashboard', (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(service.dashboard(readCookie(request, SESSION_COOKIE), branchId));
  });

  router.patch('/owner/company', (request, response) => {
    response.json({ company: service.updateCompany(readCookie(request, SESSION_COOKIE), request.body) });
  });

  router.post('/owner/branches', (request, response) => {
    response.status(201).json({ branch: service.createBranch(readCookie(request, SESSION_COOKIE), request.body) });
  });

  router.patch('/owner/branches/:branchId', (request, response) => {
    response.json({ branch: service.updateBranch(readCookie(request, SESSION_COOKIE), request.params['branchId'], request.body) });
  });

  router.post('/owner/invitations', (request, response) => {
    response.status(201).json({ invitation: service.createInvitation(readCookie(request, SESSION_COOKIE), request.body) });
  });

  router.delete('/owner/invitations/:invitationId', (request, response) => {
    service.revokeInvitation(readCookie(request, SESSION_COOKIE), request.params['invitationId']);
    response.status(204).send();
  });

  router.post('/owner/invitations/accept', (request, response) => {
    const result = service.acceptInvitation(request.body);
    clearHttpOnlyCookie(response, SESSION_COOKIE);
    setHttpOnlyCookie(response, SESSION_COOKIE, result.sessionToken, SESSION_MAX_AGE);
    response.status(201).json({ authenticated: true, profile: result.profile });
  });

  router.patch('/owner/staff/:userId/assignments', (request, response) => {
    response.json({ staff: service.setStaffAssignments(readCookie(request, SESSION_COOKIE), request.params['userId'], request.body) });
  });

  router.patch('/owner/staff/:userId/status', (request, response) => {
    response.json({ user: service.setStaffStatus(readCookie(request, SESSION_COOKIE), request.params['userId'], request.body?.status) });
  });

  return router;
}
