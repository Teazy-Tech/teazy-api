import * as Sentry from "@sentry/node";

export interface ErrorContext {
  requestId?: string;
  userId?: string;
}

/** Reports one unexpected (5xx) error. Matches `ErrorReporter` in `middleware/errorHandler.ts`. */
export type ReportError = (error: unknown, context: ErrorContext) => void;

/** The part of `@sentry/node` the reporter uses. Tests pass a fake. */
export interface SentrySdk {
  init(options: Sentry.NodeOptions): unknown;
  withScope(callback: (scope: Sentry.Scope) => void): unknown;
  captureException(error: unknown): unknown;
}

export interface SentryOptions {
  /** From `config/env.ts`. When unset, reporting is a no-op and Sentry is never started. */
  dsn?: string;
  environment: string;
  release?: string;
}

/**
 * Removes everything that could carry a token, a script or a student's name:
 * request bodies, cookies, headers and query strings.
 */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request !== undefined) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.query_string;
  }
  return event;
}

/**
 * Error reporting behind one function (README §2 rule 7). Without a DSN it
 * returns a no-op, so local runs and tests never contact Sentry.
 */
export function createSentryReporter(options: SentryOptions, sdk: SentrySdk = Sentry): ReportError {
  if (options.dsn === undefined || options.dsn === "") {
    return () => undefined;
  }

  sdk.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
    },
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
  });

  return (error, context) => {
    sdk.withScope((scope) => {
      if (context.requestId !== undefined) scope.setTag("requestId", context.requestId);
      if (context.userId !== undefined) scope.setUser({ id: context.userId });
      sdk.captureException(error);
    });
  };
}
