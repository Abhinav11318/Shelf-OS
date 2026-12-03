import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { Sql } from '../db.js';
import { AppError } from '../errors.js';
import type { IdentityAdapter } from '../auth/identity.js';
import { actorOf, asyncHandler, authenticate, parse, rateLimit, requireRole } from '../middleware/core.js';
import { listActiveProfiles } from '../repositories/profiles.repo.js';
import { archive, createBook, editBook, getBookDetail, searchBooks } from '../services/books.service.js';
import { getDashboard } from '../services/dashboard.service.js';
import { borrowBook, listAllLoans, listMemberLoans, returnLoan } from '../services/loans.service.js';
import {
  borrowBody,
  createBookBody,
  idParam,
  listBooksQuery,
  listLoansQuery,
  makeCoverValidator,
  myLoansQuery,
  patchBookBody,
  returnBody
} from './schemas.js';

export function apiRouter(cfg: AppConfig, sql: Sql, identity: IdentityAdapter): Router {
  const r = Router();
  const coverOk = makeCoverValidator(cfg.COVER_URL_ALLOWED_HOSTS);
  const createSchema = createBookBody(coverOk);
  const patchSchema = patchBookBody(coverOk);
  const writeLimit = rateLimit(sql, { name: 'write', windowSeconds: 60, max: 30, disabled: cfg.RATE_LIMIT_DISABLED });

  // Public: minimal readiness. No config, credentials or user data.
  r.get(
    '/health',
    asyncHandler(async (_req, res) => {
      try {
        await sql`select 1`;
        res.setHeader('Cache-Control', 'no-store');
        res.json({ data: { status: 'ok' } });
      } catch {
        throw new AppError('SERVICE_UNAVAILABLE');
      }
    })
  );

  // Local-only demo identity picker (PRD §2.3). Route does not exist unless DEMO_MODE.
  if (cfg.DEMO_MODE && !cfg.isProductionLike) {
    r.get(
      '/demo/users',
      asyncHandler(async (_req, res) => {
        const users = await listActiveProfiles(sql);
        res.json({ data: users.map((u) => ({ id: u.id, displayName: u.displayName, role: u.role })) });
      })
    );
  }

  r.use(authenticate(identity, sql));

  r.get('/me', (req, res) => {
    const a = actorOf(req);
    res.json({ data: { id: a.id, displayName: a.displayName, email: a.email, role: a.role } });
  });

  // ---- Books ----
  r.get(
    '/books',
    asyncHandler(async (req, res) => {
      const q = parse(listBooksQuery, req.query);
      const { items, total } = await searchBooks(sql, actorOf(req), q);
      res.json({ data: items, page: q.page, limit: q.limit, total });
    })
  );

  r.get(
    '/books/:id',
    asyncHandler(async (req, res) => {
      const { id } = parse(idParam, req.params);
      res.json({ data: await getBookDetail(sql, actorOf(req), id) });
    })
  );

  r.post(
    '/books',
    requireRole('librarian'),
    writeLimit,
    asyncHandler(async (req, res) => {
      const body = parse(createSchema, req.body);
      res.status(201).json({ data: await createBook(sql, actorOf(req), body) });
    })
  );

  r.patch(
    '/books/:id',
    requireRole('librarian'),
    writeLimit,
    asyncHandler(async (req, res) => {
      const { id } = parse(idParam, req.params);
      const body = parse(patchSchema, req.body);
      res.json({ data: await editBook(sql, actorOf(req), id, body) });
    })
  );

  r.post(
    '/books/:id/archive',
    requireRole('librarian'),
    writeLimit,
    asyncHandler(async (req, res) => {
      const { id } = parse(idParam, req.params);
      res.json({ data: await archive(sql, actorOf(req), id) });
    })
  );

  // ---- Loans ----
  r.post(
    '/loans',
    requireRole('member'),
    writeLimit,
    asyncHandler(async (req, res) => {
      const { bookId, operationId } = parse(borrowBody, req.body ?? {});
      const result = await borrowBook(sql, actorOf(req), bookId, operationId);
      res.status(result.replayed ? 200 : 201).json({ data: result.loan, meta: { replayed: result.replayed } });
    })
  );

  r.get(
    '/loans/me',
    requireRole('member'),
    asyncHandler(async (req, res) => {
      const q = parse(myLoansQuery, req.query);
      const { items, total } = await listMemberLoans(sql, actorOf(req), {
        scope: q.status,
        sort: q.status === 'active' ? 'due_asc' : 'returned_desc',
        page: q.page,
        limit: q.limit
      });
      res.json({ data: items, page: q.page, limit: q.limit, total });
    })
  );

  r.get(
    '/loans',
    requireRole('librarian'),
    asyncHandler(async (req, res) => {
      const q = parse(listLoansQuery, req.query);
      const { items, total } = await listAllLoans(sql, {
        scope: q.status,
        q: q.q,
        sort: q.status === 'returned' && q.sort === 'urgency' ? 'returned_desc' : q.sort,
        page: q.page,
        limit: q.limit
      });
      res.json({ data: items, page: q.page, limit: q.limit, total });
    })
  );

  r.post(
    '/loans/:id/return',
    writeLimit,
    asyncHandler(async (req, res) => {
      const { id } = parse(idParam, req.params);
      parse(returnBody, req.body && Object.keys(req.body).length ? req.body : undefined);
      const result = await returnLoan(sql, actorOf(req), id);
      res.json({ data: result.loan, meta: { alreadyReturned: result.alreadyReturned } });
    })
  );

  r.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      res.json({ data: await getDashboard(sql, actorOf(req)) });
    })
  );

  r.use(() => {
    throw new AppError('NOT_FOUND', 'Route not found.');
  });

  return r;
}
