import { Routes } from '@angular/router';
import { TechnicalScreenComponent } from './core/technical/technical-screen.component';
import { ProtectedScreenComponent } from './core/auth/protected-screen.component';
import { authGuard, permissionGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  {
    path: '',
    component: TechnicalScreenComponent,
    title: 'Riboyo · Base técnica',
  },
  {
    path: 'private',
    component: ProtectedScreenComponent,
    canActivate: [authGuard],
    title: 'Riboyo · M01',
  },
  {
    path: 'owner-access',
    component: ProtectedScreenComponent,
    canActivate: [permissionGuard],
    data: { permissions: ['users:read'] },
    title: 'Riboyo · roles',
  },
  { path: '**', redirectTo: '' },
];
