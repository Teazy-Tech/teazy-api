/**
 * The single error catalogue (README §5). Every failure the API returns is an
 * `AppError` with one of these codes; `errorHandler` maps the code to an HTTP
 * status and the response envelope. The frontend shows messages by code.
 */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  PAYMENT_FAILED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNREADABLE_UPLOAD: 422,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 429,
  INTERNAL: 500,
  NOT_IMPLEMENTED: 501,
  PROVIDER_UNAVAILABLE: 503,
  REQUEST_TIMEOUT: 504,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const DEFAULT_ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_FAILED: "The request contains invalid or missing fields.",
  UNAUTHENTICATED: "Authentication is required.",
  PAYMENT_FAILED: "The payment could not be processed.",
  FORBIDDEN: "You do not have permission to perform this action.",
  NOT_FOUND: "The requested resource was not found.",
  CONFLICT: "The request conflicts with the current state.",
  UNREADABLE_UPLOAD: "The uploaded file could not be read.",
  RATE_LIMITED: "Too many requests. Please try again later.",
  QUOTA_EXCEEDED: "You have reached your usage limit.",
  INTERNAL: "Something went wrong.",
  NOT_IMPLEMENTED: "This endpoint is not implemented yet.",
  PROVIDER_UNAVAILABLE: "A required service is temporarily unavailable.",
  REQUEST_TIMEOUT: "The request took too long to complete.",
};

export interface AppErrorOptions {
  /** Safe, user-facing message. Defaults to the catalogue message. */
  message?: string;
  /** Structured, non-sensitive context for the client (e.g. field errors). */
  details?: unknown;
  /** Internal cause, logged but never sent to the client. */
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    super(
      options.message ?? DEFAULT_ERROR_MESSAGES[code],
      options.cause === undefined ? undefined : { cause: options.cause },
    );

    this.name = "AppError";
    this.code = code;
    this.details = options.details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
