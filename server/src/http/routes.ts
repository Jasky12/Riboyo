import { Router } from 'express';
import { DemoService } from '../application/demo.service.ts';
import { technicalOnlyGuard } from './auth-middleware.ts';
import { AuthService } from '../application/auth.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';

export function createApiRouter(service: DemoService, authService?: AuthService): Router {
  const router = Router();

  router.get('/health', (_request, response) => {
    response.json({
      status: 'ok',
      service: 'riboyo-server',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/demo/state', technicalOnlyGuard, (_request, response) => {
    response.json(service.getState());
  });

  router.post('/demo/probes', technicalOnlyGuard, (request, response) => {
    response.status(201).json(service.createProbe(request.body));
  });

  if (authService) {
    router.get('/admin/overview', (request, response) => response.json(authService.adminOverview(readCookie(request, SESSION_COOKIE))));
    router.get('/admin/companies', (request, response) => response.json({ companies: authService.listAdminCompanies(readCookie(request, SESSION_COOKIE), typeof request.query['q'] === 'string' ? request.query['q'] : undefined) }));
    router.patch('/admin/companies/:companyId/status', (request, response) => response.json({ company: authService.setCompanyStatus(readCookie(request, SESSION_COOKIE), request.params['companyId'], request.body?.status) }));
    router.get('/admin/audit', (request, response) => response.json({ audit: authService.adminOverview(readCookie(request, SESSION_COOKIE)).recentAudit }));
  }

  return router;
}
