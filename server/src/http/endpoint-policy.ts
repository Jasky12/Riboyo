import { Router, type Request } from 'express';
import type { AuthService } from '../application/auth.service.ts';
import { AppError } from '../domain/errors.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';

// Relative to /api. Resource ownership and business rules remain in each service.
// A branch action is resolved through C02, never through a second role matrix.
export const endpoints = [
  ['get', '/health', 'health', 'public'],
  ['get', '/demo/state', 'technicalState', 'technical'],
  ['post', '/demo/probes', 'technicalProbe', 'technical'],
  ['get', '/admin/overview', 'adminOverview', 'global'],
  ['get', '/admin/companies', 'listAdminCompanies', 'global'],
  ['patch', '/admin/companies/:companyId/status', 'setCompanyStatus', 'global'],
  ['get', '/admin/audit', 'adminOverview', 'global'],
  ['post', '/auth/register', 'registerOwner', 'public'],
  ['post', '/auth/login', 'login', 'public'],
  ['get', '/auth/me', 'getProfile', 'optional'],
  ['post', '/auth/logout', 'logout', 'optional'],
  ['post', '/auth/recovery/request', 'requestRecovery', 'public'],
  ['post', '/auth/recovery/confirm', 'confirmRecovery', 'recovery'],
  ['patch', '/auth/profile', 'updateProfile', 'profile:update'],
  ['post', '/auth/change-password', 'changePassword', 'session:change_password'],
  ['patch', '/auth/session/branch', 'switchBranch', 'branch:switch'],
  ['get', '/auth/users', 'listUsers', 'users:read'],
  ['get', '/auth/users/:userId', 'getUser', 'users:read'],
  ['post', '/auth/roles', 'assignRole', 'roles:manage'],
  ['delete', '/auth/roles/:assignmentId', 'revokeRole', 'roles:manage'],
  ['get', '/owner/dashboard', 'dashboard', 'portal'],
  ['patch', '/owner/company', 'updateCompany', 'owner'],
  ['post', '/owner/branches', 'createBranch', 'owner'],
  ['patch', '/owner/branches/:branchId', 'updateBranch', 'owner'],
  ['post', '/owner/invitations', 'createInvitation', 'staff:create'],
  ['delete', '/owner/invitations/:invitationId', 'revokeInvitation', 'staff:update'],
  ['post', '/owner/invitations/accept', 'acceptInvitation', 'invitation'],
  ['patch', '/owner/staff/:userId/assignments', 'setStaffAssignments', 'staff:update'],
  ['patch', '/owner/staff/:userId/status', 'setStaffStatus', 'staff:update'],
  ['get', '/owner/menu', 'catalog', 'read'],
  ['get', '/owner/menu/published', 'publishedCatalog', 'read'],
  ['post', '/owner/menu/menus', 'createMenu', 'create'],
  ['patch', '/owner/menu/menus/:menuId', 'updateMenu', 'update'],
  ['delete', '/owner/menu/menus/:menuId', 'deleteMenu', 'delete'],
  ['post', '/owner/menu/categories', 'createCategory', 'create'],
  ['patch', '/owner/menu/categories/:categoryId', 'updateCategory', 'update'],
  ['delete', '/owner/menu/categories/:categoryId', 'deleteCategory', 'delete'],
  ['post', '/owner/menu/products', 'createProduct', 'create'],
  ['patch', '/owner/menu/products/:productId', 'updateProduct', 'update'],
  ['delete', '/owner/menu/products/:productId', 'deleteProduct', 'delete'],
  ['get', '/owner/tables', 'dashboard', 'read'],
  ['post', '/owner/tables/sectors', 'createSector', 'create'],
  ['patch', '/owner/tables/sectors/:id', 'createSector', 'update'],
  ['delete', '/owner/tables/sectors/:id', 'remove', 'delete'],
  ['post', '/owner/tables', 'createTable', 'create'],
  ['patch', '/owner/tables/:id', 'updateTable', 'update'],
  ['delete', '/owner/tables/:id', 'remove', 'delete'],
  ['post', '/owner/tables/:id/qr/revoke', 'revokeQr', 'update'],
  ['post', '/owner/tables/:id/visits', 'startVisit', 'update'],
  ['delete', '/owner/tables/:id/visits', 'endVisit', 'update'],
  ['get', '/public/tables/:qr/menu', 'publicMenu', 'qr'],
  ['get', '/public/tables/:qr/visit', 'guest', 'qr'],
  ['post', '/public/tables/:qr/visit', 'guest', 'qr'],
  ['get', '/public/tables/:qr/orders', 'guestOrders', 'diner'],
  ['post', '/public/tables/:qr/orders', 'createGuest', 'diner'],
  ['get', '/public/tables/:qr/cart', 'guestCart', 'diner'],
  ['put', '/public/tables/:qr/cart', 'guestCart', 'diner'],
  ['post', '/public/tables/:qr/calls', 'serviceCall', 'diner'],
  ['get', '/public/tables/:qr/bill', 'guestBill', 'diner'],
  ['post', '/public/tables/:qr/bill', 'guestBill', 'diner'],
  ['get', '/waiter/:branchId/dashboard', 'dashboard', 'waiter'],
  ['post', '/waiter/:branchId/orders', 'create', 'waiter'],
  ['post', '/waiter/:branchId/orders/:id/decision', 'decide', 'waiter'],
  ['post', '/waiter/:branchId/orders/:id/deliver', 'ready', 'waiter'],
  ['post', '/waiter/:branchId/tables/:id/transfer', 'transfer', 'waiter'],
  ['post', '/waiter/:branchId/orders/:id/serve-lines', 'serveLines', 'waiter'],
  ['get', '/waiter/:branchId/calls', 'serviceCalls', 'waiter'],
  ['patch', '/waiter/:branchId/calls/:id/resolve', 'resolveCall', 'waiter'],
  ['get', '/waiter/:branchId/notifications', 'notifications', 'notifications'],
  ['patch', '/waiter/:branchId/notifications/:id/read', 'notificationRead', 'notifications'],
  ['post', '/waiter/:branchId/tables/:id/bill', 'bill', 'waiter'],
  ['get', '/station/:station/:branchId/dashboard', 'stationDashboard', 'station'],
  ['post', '/station/:station/:branchId/orders/:id/transition', 'stationTransition', 'station'],
] as const;

type Endpoint = typeof endpoints[number];
type Policy = Endpoint[3];
const missing = () => new AppError('NOT_FOUND', 404, 'Route not found');
const denied = () => new AppError('AUTH_FORBIDDEN', 403, 'Access denied');
const unauthenticated = () => new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');

// Limit write DTOs that otherwise pick individual fields from untrusted objects.
// Catalog and owner services have their own resource-specific allowlists.
const inputs: Partial<Record<Endpoint[2], readonly string[]>> = {
  registerOwner: ['displayName', 'email', 'password', 'companyName', 'branchName', 'city', 'preferredLocale'],
  assignRole: ['targetUserId', 'role', 'branchId'],
  switchBranch: ['branchId'],
  changePassword: ['currentPassword', 'newPassword'],
  confirmRecovery: ['newPassword'],
  setStaffStatus: ['status'],
  setCompanyStatus: ['status'],
  createSector: ['branchId', 'name'],
  createTable: ['branchId', 'name', 'sectorId', 'capacity'],
  transfer: ['toUserId'],
  stationTransition: ['action'],
  serveLines: ['lineIndexes'],
  decide: ['decision'],
};

export function endpointGate() {
  const gate = Router();
  for (const endpoint of endpoints) {
    const [method, path] = endpoint;
    gate[method](path, (req, res, next) => {
      // Express implicitly dispatches HEAD to GET. Only health needs that alias.
      if (req.method === 'HEAD' && path !== '/health') {
        if (endpoint[3] === 'qr') return res.sendStatus(405);
        return next(missing());
      }
      res.locals.endpoint = endpoint;
      next('router');
    });
  }
  gate.all(['/public/tables/:qr/menu', '/public/tables/:qr/visit'], (_req, res) => res.sendStatus(405));
  gate.use((_req, _res, next) => next(missing()));
  return gate;
}

export function requestScope(req: Request, operation: string) {
  const endpoint: Endpoint | undefined = req.res?.locals.endpoint;
  if (!endpoint || endpoint[2] !== operation || endpoint[1] !== req.route.path ||
      endpoint[0] !== req.method.toLowerCase()) throw missing();
  const policy = endpoint[3];
  const session = readCookie(req, SESSION_COOKIE);
  if (!session && needsSession(policy)) throw unauthenticated();
  if (policy === 'station' && !['kitchen', 'bar'].includes(String(req.params.station))) throw missing();

  // Only declared selectors may influence PostgreSQL scope. A QR always resolves its own scope.
  const query = req.query;
  const body = req.body;
  const invalid = () => new AppError('INVALID_FIELD', 400, 'Invalid scope or protected field');
  const fields = inputs[endpoint[2]];
  if (fields && Object.keys(body ?? {}).some(key => !fields.includes(key))) throw invalid();
  for (const field of ['companyId', 'userId', 'actorUserId', 'sessionVersion', 'passwordHash',
    'permissions', 'roles', 'roleCodes', 'branchPermissions', 'activeBranchId', 'emailVerifiedAt']) {
    if (body?.[field] !== undefined || query[field] !== undefined) throw invalid();
  }
  if (operation !== 'assignRole' && (body?.role !== undefined || body?.targetUserId !== undefined)) throw invalid();
  // The published menu contract ignores branch hints. Do not forward them to the repository.
  const queryBranch = operation === 'publicMenu' ? undefined : query.branchId;
  if (queryBranch !== undefined && !(req.method === 'GET' &&
      ['portal', 'read', 'technical'].includes(policy))) throw invalid();
  if (body?.branchId !== undefined && !(policy === 'create' || operation === 'createSector' || operation === 'technicalProbe' ||
      operation === 'switchBranch' || operation === 'assignRole')) throw invalid();
  const branch = req.params.branchId ?? queryBranch ?? body?.branchId;
  if (branch != null && (typeof branch !== 'string' || !branch.trim() || branch !== branch.trim())) throw invalid();
  return { session, branch, policy };
}

export function needsSession(policy: Policy) {
  return !['public', 'optional', 'qr', 'diner', 'recovery', 'invitation'].includes(policy);
}

export function authorize(auth: AuthService, req: Request, scope: ReturnType<typeof requestScope>) {
  const { policy, session, branch } = scope;
  if (!needsSession(policy)) return; // Proof verification belongs to the QR, recovery and invitation services.
  const context = auth.requireContext(session, false);
  const { roleCodes, user, permissions } = context;
  const tenant = !!user.companyId && !roleCodes.includes('super_admin');
  const owner = tenant && roleCodes.includes('owner');
  const manager = tenant && roleCodes.includes('branch_admin');
  const selected = branch ?? context.session.activeBranchId;
  const operate = (station: 'waiter' | 'kitchen' | 'bar') =>
    !!branch && auth.canOperate(context, branch, station);
  switch (policy) {
    case 'global':
      if (!user.companyId && roleCodes.includes('super_admin')) return;
      break;
    case 'technical':
      if (owner && selected && auth.canPerformBranchAction(context, selected, 'read')) return;
      break;
    case 'owner':
      if (owner) return;
      break;
    case 'portal':
      if (owner || manager) return;
      break;
    case 'staff:create': case 'staff:update':
      if (owner || (manager && context.roles.some(r => r.role === 'branch_admin' && r.branchId &&
          auth.canPerformBranchAction(context, r.branchId, policy === 'staff:create' ? 'create' : 'update')))) return;
      break;
    case 'read': case 'create': case 'update': case 'delete':
      if ((owner || manager) && selected && auth.canPerformBranchAction(context, selected, policy)) return;
      break;
    case 'waiter':
      if (operate('waiter')) return;
      break;
    case 'station':
      if ((req.params.station === 'kitchen' || req.params.station === 'bar') && operate(req.params.station)) return;
      break;
    case 'notifications':
      if (operate('waiter') || operate('kitchen') || operate('bar')) return;
      break;
    case 'users:read': case 'roles:manage': case 'profile:update':
    case 'session:change_password': case 'branch:switch':
      if (permissions.includes(policy)) return;
      break;
  }
  throw denied();
}
