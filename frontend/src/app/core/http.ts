import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize, from, switchMap, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { LoadingService } from './notify.service';

/** Attaches the bearer token (or the local demo identity) to API calls only. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiBaseUrl)) return next(req);
  const auth = inject(AuthService);
  const loading = inject(LoadingService);
  loading.start();
  return from(auth.accessToken()).pipe(
    switchMap((token) => {
      let headers = req.headers.set('X-Request-Id', crypto.randomUUID());
      if (token) headers = headers.set('Authorization', `Bearer ${token}`);
      const demo = auth.demoHeader();
      if (demo && environment.demoMode) headers = headers.set('X-Demo-User-Id', demo);
      return next(req.clone({ headers }));
    }),
    tap({
      error: (err: unknown) => {
        if (err instanceof HttpErrorResponse && err.status === 401 && !req.url.endsWith('/me')) {
          void auth.handleUnauthenticated();
        }
      }
    }),
    finalize(() => loading.stop())
  );
};
