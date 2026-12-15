import { AuthService } from '../application/auth.service.ts';
import express from 'express';
import type { Express } from 'express';
import { DemoService } from '../application/demo.service.ts';
import { errorHandler, notFound } from './error-handler.ts';
import { createApiRouter } from './routes.ts';
import { createAuthRouter } from './auth-routes.ts';
import { requestOriginGuard } from './auth-middleware.ts';
import { InMemoryDemoRepository } from '../repositories/in-memory-demo.repository.ts';
import { MemoryStore } from '../store/memory-store.ts';

export function createApp(): Express {
  const store = new MemoryStore();
  const repository = new InMemoryDemoRepository(store);
  const service = new DemoService(repository);
  const authService = new AuthService(store);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(requestOriginGuard);
  app.use('/api', createApiRouter(service));
  app.use('/api', createAuthRouter(authService));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
