import { AuthService } from '../application/auth.service.ts';
import { endpointGate } from './endpoint-policy.ts';
import { createDatabase } from '../db/client.ts';
import { PostgresIdentity } from '../repositories/postgres-identity.ts';
import { IdentityRepository } from '../repositories/identity.repository.ts';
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
import { PostgresDemoRepository } from '../repositories/postgres-demo.repository.ts';
import { MemoryStore } from '../store/memory-store.ts';
import { allowsSimulation } from '../security/environment.ts';
import { hashPassword, validatePassword } from '../security/password.ts';
import { TableManagementService } from '../application/table-management.service.ts';
import { createTableRouter, createPublicTableRouter } from './table-routes.ts';
import { seedData, testSeedData } from '../fixtures/seed.js';
import { WaiterService } from '../application/waiter.service.ts';
import { createWaiterRouter } from './waiter-routes.ts';
import { PostgresOperationalRepository } from '../repositories/postgres-operational.ts';
import { isAllowedOrigin } from './origins.ts';

export function createApp(options: { testMemory?: boolean } = {}): Express {
  if (options.testMemory && !process.env['NODE_TEST_CONTEXT'])
    throw new Error('Memory identity is restricted to unit tests');
  const database = options.testMemory ? undefined : createDatabase();
  const pg = database && new PostgresIdentity(database.pool);
  const demoEnabled = allowsSimulation() && process.env['RIBOYO_DEMO_DATA'] === '1';
  const seed = structuredClone(
    (!pg && demoEnabled ? seedData : testSeedData) as import('../domain/models.ts').SeedData,
  );
  const store = new MemoryStore(seed, pg?.current);
  const operationalRepository = pg ? new PostgresOperationalRepository(store) : undefined;
  const operationalStore = operationalRepository ? operationalRepository.serviceFacade() : store;
  const repository = pg ? new PostgresDemoRepository(operationalStore) : new InMemoryDemoRepository(store);
  const service = new DemoService(repository);
  const identity = pg ? new IdentityRepository(pg.current, true) : store;
  const authService = new AuthService(identity);
  const ownerService = new OwnerManagementService(authService, identity);
  const menuService = new MenuManagementService(authService, operationalStore);
  const tableService = new TableManagementService(authService, operationalStore);
  if (pg) pg.operational = operationalRepository;
  if (pg) tableService.setSessionResolver((qr, session) => pg.operational!.resolveGuest(qr, session));
  const waiterService = new WaiterService(authService, operationalStore);
  const app = express();
  if (!pg && allowsSimulation() && process.env['RIBOYO_TEST_SUPER_ADMIN'] === '1') {
    const email = process.env['RIBOYO_TEST_ADMIN_EMAIL']?.trim().toLowerCase();
    const password = process.env['RIBOYO_TEST_ADMIN_PASSWORD'];
    if (!email || !/^[^@\s]+@example\.test$/.test(email) || !password || store.getUserByEmail(email)) {
      throw new Error('Test admin requires an unused @example.test address and a password');
    }
    validatePassword(password);
    const ready = hashPassword(password).then(passwordHash => {
      const user = store.createUser({
        email,
        displayName: 'Super Admin M02',
        companyId: null,
        status: 'active',
        preferredLocale: 'es',
        emailVerifiedAt: new Date().toISOString(),
        passwordHash,
      });
      store.createRoleAssignment({ userId: user.id, companyId: null, branchId: null, role: 'super_admin' });
    }).then(() => null, error => ({ error }));
    app.use(async (_req, _res, next) => {
      const failure = await ready;
      next(failure?.error);
    });
  }
  app.locals.testMemory = options.testMemory === true;
  app.locals.auth = authService;
  app.locals.identity = pg;
  app.locals.pool = database?.pool;
  app.locals.operational = pg?.operational;
  if (database) {
    database.pool.on('error', () => console.error('PostgreSQL connection lost'));
    const prune = setInterval(
      () =>
        void database.pool
          .query('SELECT riboyo_prune_limits()')
          .catch(() => console.error('Rate limit cleanup unavailable')),
      3600000,
    );
    prune.unref();
    app.locals.close = async () => {
      clearInterval(prune);
      await database.pool.end();
    };
  }

  app.disable('x-powered-by');
  app.use((request, response, next) => {
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (process.env['NODE_ENV'] === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const origin = request.headers.origin;
    if (origin) {
      try {
        const url = new URL(origin);
        const privateOrigin = isAllowedOrigin(origin);
        if (privateOrigin) {
          response.setHeader('Access-Control-Allow-Origin', origin);
          response.setHeader('Access-Control-Allow-Credentials', 'true');
          response.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
          response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Origin, X-Riboyo-Technical');
          response.setHeader('Vary', 'Origin');
        }
        if (request.method === 'OPTIONS') {
          if (!privateOrigin) return response.sendStatus(403);
          return response.sendStatus(204);
        }
      } catch {
        if (request.method === 'OPTIONS') return response.sendStatus(403);
      }
    } else if (request.method === 'OPTIONS') return response.sendStatus(403);
    next();
  });
  const productJson = express.json({ limit: '3mb' });
  app.post('/api/owner/menu/products', productJson);
  app.patch('/api/owner/menu/products/:productId', productJson);
  app.use(express.json({ limit: '16kb' }));
  app.use(requestOriginGuard);
  app.use('/api', endpointGate());
  app.use('/api', createApiRouter(service, authService));
  app.use('/api', createAuthRouter(authService));
  app.use('/api', createOwnerRouter(ownerService));
  app.use('/api', (req, res, next) => {
    res.locals.operational = true;
    next();
  });
  app.use('/api', createMenuRouter(menuService));
  app.use('/api', createPublicTableRouter(tableService));
  app.use('/api', createTableRouter(tableService));
  app.use('/api', createWaiterRouter(waiterService, tableService));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
