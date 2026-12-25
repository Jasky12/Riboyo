import { AuthService } from '../application/auth.service.ts';
import { OwnerManagementService } from '../application/owner-management.service.ts';
import { MenuManagementService } from '../application/menu-management.service.ts';
import express from 'express';
import type { Express } from 'express';
import { DemoService } from '../application/demo.service.ts';
import { errorHandler, notFound } from './error-handler.ts';
import { createApiRouter } from './routes.ts';
import { createAuthRouter } from './auth-routes.ts';
import { createOwnerRouter } from './owner-routes.ts';
import { createMenuRouter } from './menu-routes.ts';
import { requestOriginGuard } from './auth-middleware.ts';
import { InMemoryDemoRepository } from '../repositories/in-memory-demo.repository.ts';
import { MemoryStore } from '../store/memory-store.ts';
import { allowsSimulation } from '../security/environment.ts';
import { hashPassword, validatePassword } from '../security/password.ts';
import { TableManagementService } from '../application/table-management.service.ts';
import { createTableRouter, createPublicTableRouter } from './table-routes.ts';
import { seedData, testSeedData } from '../fixtures/seed.js';
import { WaiterService } from '../application/waiter.service.ts';
import { createWaiterRouter } from './waiter-routes.ts';

export function createApp(): Express {
  const demoEnabled = allowsSimulation() && process.env['RIBOYO_DEMO_DATA'] === '1';
  const store = new MemoryStore((demoEnabled ? seedData : testSeedData) as import('../domain/models.ts').SeedData);
  const repository = new InMemoryDemoRepository(store);
  const service = new DemoService(repository);
  const authService = new AuthService(store);
  const ownerService = new OwnerManagementService(authService, store);
  const menuService = new MenuManagementService(authService, store);
  const tableService = new TableManagementService(authService, store);
  const waiterService = new WaiterService(authService,store);
  if (allowsSimulation() && process.env['RIBOYO_TEST_SUPER_ADMIN'] === '1') {
    const email = process.env['RIBOYO_TEST_ADMIN_EMAIL']?.trim().toLowerCase();
    const password = process.env['RIBOYO_TEST_ADMIN_PASSWORD'];
    if (!email || !/^[^@\s]+@example\.test$/.test(email) || !password || store.getUserByEmail(email)) {
      throw new Error('Test admin requires an unused @example.test address and a password');
    }
    validatePassword(password);
    const user = store.createUser({
      email, displayName: 'Super Admin M02', companyId: null, status: 'active',
      preferredLocale: 'es', emailVerifiedAt: new Date().toISOString(), passwordHash: hashPassword(password),
    });
    store.createRoleAssignment({ userId: user.id, companyId: null, branchId: null, role: 'super_admin' });
  }
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(requestOriginGuard);
  app.use('/api', createApiRouter(service, authService));
  app.use('/api', createAuthRouter(authService));
  app.use('/api', createOwnerRouter(ownerService));
  app.use('/api', createMenuRouter(menuService));
  app.use('/api', createPublicTableRouter(tableService));
  app.use('/api', createTableRouter(tableService));
  app.use('/api', createWaiterRouter(waiterService,tableService));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
