import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { errorHandler } from "../../src/middleware/error-handler.js";
import { zProblemDetails } from "../../src/generated/zod.gen";
import { ValidationFailedError } from "../../src/errors/problem.js";
import { CheckNotFoundError } from "../../src/services/checker/errors.js";

// Replace the logger, so the tests stay quiet and can check what gets logged
const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("../../src/middleware/logger.js", () => ({
  baseLogger: {
    child: () => ({ error: logError, warn: vi.fn(), info: vi.fn() }),
  },
}));

// A tiny app whose only route throws the given error
function appThrowing(error: unknown) {
  const app = new Hono();
  app.get("/boom", () => {
    throw error;
  });
  app.onError(errorHandler);
  return app;
}

const call = (error: unknown) => appThrowing(error).request("/boom");

beforeEach(() => {
  logError.mockClear();
});

async function expectProblem(res: Response) {
  expect(res.headers.get("content-type")).toContain("application/problem+json");
  return zProblemDetails.parse(await res.json());
}

describe("errorHandler", () => {
  it("answers a validation error with 400 and the first message", async () => {
    const result = z.object({ email: z.email() }).safeParse({ email: "nope" });
    const zodError = result.error!;

    const res = await call(zodError);
    expect(res.status).toBe(400);
    expect(await expectProblem(res)).toMatchObject({
      type: "/problems/validation-failed",
      title: "Validation failed",
      status: 400,
      errors: [{ path: ["email"], message: zodError.issues[0]!.message }],
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it("answers invalid JSON with 400", async () => {
    const res = await call(new SyntaxError("Unexpected token"));
    expect(res.status).toBe(400);
    expect(await expectProblem(res)).toMatchObject({
      type: "/problems/invalid-json",
      status: 400,
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    [400, "/problems/bad-request", "Bad request"],
    [401, "/problems/unauthenticated", "Authentication required"],
    [404, "/problems/not-found", "Not found"],
    [429, "/problems/too-many-requests", "Too many requests"],
  ])(
    "maps an HTTPException with %i to its problem type",
    async (status, type, title) => {
      const res = await call(
        new HTTPException(status as 400 | 401 | 404 | 429, {
          message: "Some detail",
        })
      );
      expect(res.status).toBe(status);
      expect(await expectProblem(res)).toEqual({
        type,
        title,
        status,
        detail: "Some detail",
      });
    }
  );

  it("leaves out detail when the HTTPException has no message", async () => {
    const res = await call(new HTTPException(401));
    expect(await expectProblem(res)).not.toHaveProperty("detail");
  });

  it("hides the details of an unexpected error and logs them", async () => {
    const res = await call(
      new Error("connection to db with password hunter2 failed")
    );
    expect(res.status).toBe(500);

    const body = await expectProblem(res);
    expect(body).toMatchObject({ type: "/problems/internal", status: 500 });
    expect(body).not.toHaveProperty("detail");

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0]![0]).toMatchObject({
      err: expect.any(Error),
      path: "/boom",
      method: "GET",
    });
  });

  it("hides the message of an HTTPException with status 500", async () => {
    const res = await call(
      new HTTPException(500, { message: "internal detail" })
    );
    expect(res.status).toBe(500);
    expect(await res.clone().text()).not.toContain("internal detail");
    await expectProblem(res);
  });

  it("keeps the status of an HTTPException with 502 but hides its message", async () => {
    const res = await call(new HTTPException(502, { message: "smtp refused" }));
    expect(res.status).toBe(502);
    expect(await res.clone().text()).not.toContain("smtp refused");
    expect(await expectProblem(res)).toMatchObject({
      type: "/problems/bad-gateway",
      status: 502,
    });
  });

  it("answers a ValidationFailedError with 400 and the given field errors", async () => {
    const res = await call(
      new ValidationFailedError([
        { path: ["answers", "sector"], message: "Required" },
      ])
    );

    expect(res.status).toBe(400);
    expect(await expectProblem(res)).toMatchObject({
      type: "/problems/validation-failed",
      title: "Validation failed",
      status: 400,
      errors: [{ path: ["answers", "sector"], message: "Required" }],
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it("answers a CheckNotFoundError with 404", async () => {
    const res = await call(new CheckNotFoundError());
    expect(res.status).toBe(404);
    expect(await expectProblem(res)).toMatchObject({
      type: "/problems/not-found",
      status: 404,
      detail: "Check not found",
    });
    expect(logError).not.toHaveBeenCalled();
  });
});
