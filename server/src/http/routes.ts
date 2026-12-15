import { Router } from 'express';
import { DemoService } from '../application/demo.service.ts';
import { technicalOnlyGuard } from './auth-middleware.ts';

export function createApiRouter(service: DemoService): Router {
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

  return router;
}
