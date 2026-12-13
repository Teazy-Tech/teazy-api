import type { ErrorEvent, NodeOptions, Scope } from "@sentry/node";
import { describe, expect, it, vi } from "vitest";
import { createSentryReporter, scrubEvent, type SentrySdk } from "./sentry.js";

function fakeSdk() {
  const scope = { setTag: vi.fn(), setUser: vi.fn() };
  const sdk = {
    init: vi.fn<(options: NodeOptions) => unknown>(),
    withScope: vi.fn((callback: (scope: Scope) => void) => callback(scope as unknown as Scope)),
    captureException: vi.fn<(error: unknown) => unknown>(),
  } satisfies SentrySdk;
  return { sdk, scope };
}

describe("createSentryReporter", () => {
  it.each([undefined, ""])("is a no-op that never starts Sentry when the DSN is %j", (dsn) => {
    const { sdk } = fakeSdk();
    const report = createSentryReporter({ dsn, environment: "test" }, sdk);

    report(new Error("boom"), { requestId: "req-1" });

    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("starts Sentry once without personal data or tracing", () => {
    const { sdk } = fakeSdk();
    createSentryReporter({ dsn: "https://key@o0.ingest.sentry.io/1", environment: "staging" }, sdk);

    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init.mock.calls[0]![0]).toMatchObject({
      dsn: "https://key@o0.ingest.sentry.io/1",
      environment: "staging",
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        genAI: { inputs: false, outputs: false },
      },
    });
  });

  it("reports the error with the request id and user id only", () => {
    const { sdk, scope } = fakeSdk();
    const report = createSentryReporter(
      { dsn: "https://key@o0.ingest.sentry.io/1", environment: "test" },
      sdk,
    );
    const error = new Error("boom");

    report(error, { requestId: "req-1", userId: "user-a" });

    expect(scope.setTag).toHaveBeenCalledWith("requestId", "req-1");
    expect(scope.setUser).toHaveBeenCalledWith({ id: "user-a" });
    expect(sdk.captureException).toHaveBeenCalledWith(error);
  });

  it("does not set a user for anonymous requests", () => {
    const { sdk, scope } = fakeSdk();
    const report = createSentryReporter(
      { dsn: "https://key@o0.ingest.sentry.io/1", environment: "test" },
      sdk,
    );

    report(new Error("boom"), {});

    expect(scope.setUser).not.toHaveBeenCalled();
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });
});

describe("scrubEvent", () => {
  it("drops request bodies, cookies, headers and query strings", () => {
    const event = {
      type: undefined,
      request: {
        url: "https://api.example.com/api/v1/documents/ocr",
        method: "POST",
        data: "student script",
        cookies: { session: "secret" },
        headers: { authorization: "Bearer secret" },
        query_string: "token=secret",
      },
    } as ErrorEvent;

    const scrubbed = scrubEvent(event);

    expect(scrubbed.request).toEqual({
      url: "https://api.example.com/api/v1/documents/ocr",
      method: "POST",
    });
    expect(JSON.stringify(scrubbed)).not.toContain("secret");
  });

  it("is applied by beforeSend", () => {
    const { sdk } = fakeSdk();
    createSentryReporter({ dsn: "https://key@o0.ingest.sentry.io/1", environment: "test" }, sdk);
    const beforeSend = sdk.init.mock.calls[0]![0].beforeSend!;
    const event = { type: undefined, request: { data: "student script" } } as ErrorEvent;

    expect(beforeSend(event, {})).toEqual({ type: undefined, request: {} });
  });
});
