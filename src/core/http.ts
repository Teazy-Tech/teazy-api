/**
 * Framework-free HTTP helpers (README §5, §6). `core` must not import Express,
 * so the response shape is expressed structurally; Express `Response` satisfies
 * it at call sites.
 */
export interface HttpResponseLike {
  status(code: number): HttpResponseLike;
  json(body: unknown): unknown;
}

export interface SuccessEnvelope<T> {
  data: T;
  meta?: unknown;
}

export interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface ErrorEnvelope {
  error: ErrorBody;
}

export interface SendOptions {
  status?: number;
  meta?: unknown;
}

/** `{ data, meta? }` — the only success shape the API returns. */
export function sendData<T>(res: HttpResponseLike, data: T, options: SendOptions = {}): unknown {
  const { status = 200, meta } = options;
  const body: SuccessEnvelope<T> = meta === undefined ? { data } : { data, meta };

  return res.status(status).json(body);
}

export function sendCreated<T>(res: HttpResponseLike, data: T, meta?: unknown): unknown {
  return sendData(res, data, meta === undefined ? { status: 201 } : { status: 201, meta });
}

/** `{ error: { code, message, details?, requestId } }` — the only error shape. */
export function toErrorBody(
  error: { code: string; message: string; details?: unknown },
  requestId?: string,
): ErrorEnvelope {
  const body: ErrorEnvelope = {
    error: { code: error.code, message: error.message },
  };

  if (error.details !== undefined) {
    body.error.details = error.details;
  }

  if (requestId !== undefined) {
    body.error.requestId = requestId;
  }

  return body;
}

export type Next = (error?: unknown) => void;

/**
 * Express 5 forwards rejected promises, but keeping the guard here means a
 * thrown/rejected handler always lands in `errorHandler`, in every Express
 * version and in tests.
 */
export function asyncHandler<Req, Res>(
  handler: (req: Req, res: Res, next: Next) => unknown,
): (req: Req, res: Res, next: Next) => void {
  return (req, res, next) => {
    try {
      Promise.resolve(handler(req, res, next)).catch(next);
    } catch (error) {
      next(error);
    }
  };
}
