import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';
import type { Role } from './models';

// UI-only guards: they hide and redirect. The API enforces every permission.

export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.me() ? true : router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.me() ? router.createUrlTree([auth.homeRoute()]) : true;
};

export const roleGuard = (role: Role): CanActivateFn => async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  if (!auth.me()) return router.createUrlTree(['/login']);
  return auth.role() === role ? true : router.createUrlTree([auth.homeRoute()]);
};

export const homeRedirect: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return router.createUrlTree([auth.me() ? auth.homeRoute() : '/login']);
};
