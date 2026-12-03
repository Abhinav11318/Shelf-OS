import type { Routes } from '@angular/router';
import { authGuard, guestGuard, homeRedirect, roleGuard } from './core/guards';
import { Shell } from './layout/shell';

// Feature routes are lazy-loaded to keep the initial bundle small (PRD §9.1).
export const routes: Routes = [
  { path: 'login', canActivate: [guestGuard], title: 'Sign in · ShelfOS', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', canActivate: [homeRedirect], children: [] },
      // Member
      { path: 'home', canActivate: [roleGuard('member')], title: 'Overview · ShelfOS', loadComponent: () => import('./features/member/member-home').then((m) => m.MemberHome) },
      { path: 'catalogue', canActivate: [roleGuard('member')], title: 'Catalogue · ShelfOS', loadComponent: () => import('./features/books/catalogue').then((m) => m.Catalogue) },
      { path: 'my-loans', canActivate: [roleGuard('member')], title: 'My loans · ShelfOS', loadComponent: () => import('./features/member/my-loans').then((m) => m.MyLoans) },
      { path: 'history', canActivate: [roleGuard('member')], title: 'Loan history · ShelfOS', data: { history: true }, loadComponent: () => import('./features/member/my-loans').then((m) => m.MyLoans) },
      // Shared book detail (role-appropriate actions)
      { path: 'catalogue/:id', title: 'Book · ShelfOS', loadComponent: () => import('./features/books/book-detail').then((m) => m.BookDetailPage) },
      // Librarian
      { path: 'overview', canActivate: [roleGuard('librarian')], title: 'Overview · ShelfOS', loadComponent: () => import('./features/librarian/overview').then((m) => m.LibrarianOverview) },
      { path: 'books', canActivate: [roleGuard('librarian')], title: 'Catalogue · ShelfOS', loadComponent: () => import('./features/librarian/manage-books').then((m) => m.ManageBooks) },
      { path: 'loans', canActivate: [roleGuard('librarian')], title: 'Active loans · ShelfOS', loadComponent: () => import('./features/librarian/all-loans').then((m) => m.AllLoans) },
      { path: 'circulation-history', canActivate: [roleGuard('librarian')], title: 'History · ShelfOS', data: { history: true }, loadComponent: () => import('./features/librarian/all-loans').then((m) => m.AllLoans) }
    ]
  },
  { path: '**', redirectTo: '' }
];
