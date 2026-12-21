import { Routes } from '@angular/router';
import { authGuard, ownerGuard, permissionGuard } from './core/auth/auth.guard';
import { superAdminGuard } from './core/auth/auth.guard';
const loadProtected = () => import('./core/auth/protected-screen.component').then(m => m.ProtectedScreenComponent);

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./core/public/public-entry.component').then(m => m.PublicEntryComponent),
    title: 'Riboyo · Todos los sabores',
  },
  {
    path: 'dev/technical',
    loadComponent: () => import('./core/technical/technical-screen.component').then(m => m.TechnicalScreenComponent),
    title: 'Riboyo · comprobación técnica',
  },
  {
    path: 'private',
    loadComponent: loadProtected,
    canActivate: [authGuard],
    title: 'Riboyo · M01',
  },
  { path: 'owner', loadComponent: () => import('./core/owner/owner-dashboard.component').then(m => m.OwnerDashboardComponent), canActivate: [ownerGuard], title: 'Riboyo · Mi empresa' },
  { path: 'owner/menu', loadComponent: () => import('./core/menu/menu-products.component').then(m => m.MenuProductsComponent), canActivate: [ownerGuard], title: 'Riboyo · Menús y productos' },
  { path: 'invite/:token', loadComponent: () => import('./core/owner/invitation-acceptance.component').then(m => m.InvitationAcceptanceComponent), title: 'Riboyo · Invitación' },
  {
    path: 'owner-access',
    loadComponent: loadProtected,
    canActivate: [permissionGuard],
    data: { permissions: ['users:read'] },
    title: 'Riboyo · roles',
  },
  { path: 'admin', loadComponent: () => import('./core/admin/super-admin.component').then(m => m.SuperAdminComponent), canActivate: [superAdminGuard], title: 'Riboyo · Super Admin' },
  { path: '**', redirectTo: '' },
];
