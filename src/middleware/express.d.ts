import type { Logger } from "pino";
import type { AuthUser } from "./authenticate.js";

declare global {
  namespace Express {
    interface Request {
      /** Set by `requestContext`; reused by every log line and error response. */
      requestId: string;
      /** Child logger bound to `requestId` (and later `userId`). */
      log: Logger;
      /** Set by `authenticate`; the only trusted source of the user id. */
      user?: AuthUser;
      /** Exact request bytes, captured by `rawBody` before JSON parsing. */
      rawBody?: Buffer;
    }
  }
}

export {};
