import { Routes } from '@angular/router';
import { authGuard, permissionGuard } from './core/auth/auth.guard';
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
