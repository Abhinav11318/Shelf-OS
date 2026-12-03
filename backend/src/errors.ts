export type ErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BOOK_UNAVAILABLE'
  | 'LOAN_LIMIT_REACHED'
  | 'DUPLICATE_ACTIVE_LOAN'
  | 'COPIES_BELOW_ACTIVE'
  | 'ACTIVE_LOANS_EXIST'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

const STATUS: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BOOK_UNAVAILABLE: 409,
  LOAN_LIMIT_REACHED: 409,
  DUPLICATE_ACTIVE_LOAN: 409,
  COPIES_BELOW_ACTIVE: 409,
  ACTIVE_LOANS_EXIST: 409,
  IDEMPOTENCY_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500
};

const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  INVALID_INPUT: 'The request is invalid.',
  UNAUTHENTICATED: 'Please sign in to continue.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'The requested resource was not found.',
  BOOK_UNAVAILABLE: 'This book is no longer available.',
  LOAN_LIMIT_REACHED: 'You already have 3 active loans. Return a book to borrow another.',
  DUPLICATE_ACTIVE_LOAN: 'You already have an active loan for this book.',
  COPIES_BELOW_ACTIVE: 'Total copies cannot be lower than the number of copies currently on loan.',
  ACTIVE_LOANS_EXIST: 'This book cannot be archived while copies are on loan.',
  IDEMPOTENCY_CONFLICT: 'This operation ID was already used for a different request.',
  PAYLOAD_TOO_LARGE: 'The request body is too large.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  SERVICE_UNAVAILABLE: 'The service is temporarily unavailable. Please try again shortly.',
  INTERNAL_ERROR: 'Something went wrong. Please try again.'
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: unknown,
    readonly retryAfterSeconds?: number
  ) {
    super(message ?? DEFAULT_MESSAGE[code]);
    this.status = STATUS[code];
  }
}
