import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.load().pipe(map((profile) => profile ? true : router.parseUrl('/')));
};

export const permissionGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const permissions = (route.data['permissions'] as string[] | undefined) ?? [];
  return auth.load().pipe(map((profile) => {
    if (!profile) return router.parseUrl('/');
    return permissions.every((permission) => profile.permissions.includes(permission))
      ? true
      : router.parseUrl('/');
  }));
};

export const superAdminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.load().pipe(map((profile) => profile?.roles.some((role) => role.role === 'super_admin') ? true : router.parseUrl('/')));
};

export const ownerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.load().pipe(map((profile) => profile?.roles.some((role) => role.role === 'owner' || role.role === 'branch_admin') && profile.permissions.includes('company:read') ? true : router.parseUrl('/')));
};
export const waiterGuard: CanActivateFn = () => {
  const auth=inject(AuthService),router=inject(Router);
  return auth.load().pipe(map(profile=>profile?.roles.some(role=>role.role==='waiter')?true:router.parseUrl('/')));
};
export const stationGuard: CanActivateFn = () => {
  const auth=inject(AuthService),router=inject(Router);
  return auth.load().pipe(map(profile=>profile?.roles.some(role=>role.role==='waiter'||role.role==='kitchen'||role.role==='bar')?true:router.parseUrl('/')));
};
