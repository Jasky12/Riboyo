import { execute } from './execute.ts';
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

  router.get('/demo/state', technicalOnlyGuard, async (request, response) => {
    response.locals.operational = true;
    response.json(await execute(request, 'technicalState', () => {
      const context = request.app.locals.auth.requireContext(readCookie(request, SESSION_COOKIE));
      return service.getState(context.user.companyId);
    }));
  });

  router.post('/demo/probes', technicalOnlyGuard, async (request, response) => {
    response.locals.operational = true;
    response
      .status(201)
      .json(await execute(request, 'technicalProbe', () => service.createProbe(request.body)));
  });

  if (authService) {
    router.get('/admin/overview', async (request, response) =>
      response.json(
        await execute(request, 'adminOverview', () =>
          authService.adminOverview(readCookie(request, SESSION_COOKIE)),
        ),
      ),
    );
    router.get('/admin/companies', async (request, response) =>
      response.json({
        companies: await execute(request, 'listAdminCompanies', () =>
          authService.listAdminCompanies(
            readCookie(request, SESSION_COOKIE),
            typeof request.query['q'] === 'string' ? request.query['q'] : undefined,
          ),
        ),
      }),
    );
    router.patch('/admin/companies/:companyId/status', async (request, response) =>
      response.json({
        company: await execute(request, 'setCompanyStatus', () =>
          authService.setCompanyStatus(
            readCookie(request, SESSION_COOKIE),
            request.params['companyId'],
            request.body?.status,
          ),
        ),
      }),
    );
    router.get('/admin/audit', async (request, response) =>
      response.json({
        audit: (
          await execute(request, 'adminOverview', () =>
            authService.adminOverview(readCookie(request, SESSION_COOKIE)),
          )
        ).recentAudit,
      }),
    );
  }

  return router;
}
