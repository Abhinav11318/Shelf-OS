import { z } from 'zod';

export const uuid = z.string().uuid({ message: 'Must be a valid UUID' }).transform((s) => s.toLowerCase());

export const idParam = z.object({ id: uuid });

const page = z.coerce.number().int().min(1).max(10_000).default(1);
const limit = z.coerce.number().int().min(1).max(50).default(20);

export const listBooksQuery = z.object({
  q: z.string().trim().max(100).optional(),
  availability: z.enum(['all', 'available', 'unavailable', 'archived']).default('all'),
  includeArchived: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  page,
  limit
});

export const listLoansQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'overdue', 'returned', 'all']).default('active'),
  sort: z.enum(['urgency', 'due_asc', 'due_desc', 'borrowed_desc', 'returned_desc']).default('urgency'),
  page,
  limit
});

export const myLoansQuery = z.object({
  status: z.enum(['active', 'returned']).default('active'),
  page,
  limit
});

/** Borrow payload: only bookId + operationId. Unknown keys (memberId, dueAt...) are rejected. */
export const borrowBody = z.strictObject({ bookId: uuid, operationId: uuid });

/** Return payload: nothing. returnedBy/returnedAt are never accepted from the client. */
export const returnBody = z.strictObject({}).optional();

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional().transform((v) => (v === '' ? null : v));

export function bookFields(coverAllowed: (url: string) => boolean) {
  return {
    title: text(300),
    author: text(200),
    description: optionalText(5000),
    category: optionalText(100),
    isbn: z
      .union([z.string().trim().regex(/^[0-9X-]{10,17}$/i, 'ISBN must be 10-17 digits, X or hyphens'), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v.toUpperCase() : v === '' ? null : v)),
    coverUrl: z
      .union([z.string().trim().max(1000), z.null()])
      .optional()
      .transform((v) => (v === '' ? null : v))
      .refine((v) => v === undefined || v === null || coverAllowed(v), 'Cover URL must be an approved https image location'),
    publisher: optionalText(200),
    publishedYear: z.union([z.number().int().min(1000).max(2100), z.null()]).optional(),
    shelfLocation: optionalText(50),
    totalCopies: z.number().int('Copies must be a whole number').min(0).max(10_000)
  };
}

export function createBookBody(coverAllowed: (url: string) => boolean) {
  return z.strictObject(bookFields(coverAllowed));
}

export function patchBookBody(coverAllowed: (url: string) => boolean) {
  return z
    .strictObject(bookFields(coverAllowed))
    .partial()
    .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to update');
}

export function makeCoverValidator(allowedHosts: string[]) {
  return (url: string): boolean => {
    if (/^\/covers\/[A-Za-z0-9._-]+\.(webp|avif|jpg|jpeg|png|svg)$/.test(url)) return true;
    try {
      const u = new URL(url);
      return u.protocol === 'https:' && allowedHosts.includes(u.hostname) && !u.username && !u.password;
    } catch {
      return false;
    }
  };
}
