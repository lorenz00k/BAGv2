import { HTTPException } from "hono/http-exception";
import { ZodError, type z } from "zod";
import type { zProblemDetails } from "../generated/zod.gen.js";
import { CheckNotFoundError } from "../services/checker/errors.js";

export type ProblemDetails = z.infer<typeof zProblemDetails>;

const BY_STATUS: Record<number, { type: string; title: string }> = {
  400: { type: "/problems/bad-request", title: "Bad request" },
  401: { type: "/problems/unauthenticated", title: "Authentication required" },
  404: { type: "/problems/not-found", title: "Not found" },
  429: { type: "/problems/too-many-requests", title: "Too many requests" },
  500: { type: "/problems/internal", title: "Internal server error" },
  502: { type: "/problems/bad-gateway", title: "Upstream service failed" },
};

export type FieldError = NonNullable<ProblemDetails["errors"]>[number];

export class ValidationFailedError extends Error {
  constructor(public readonly errors: FieldError[]) {
    super("Validation failed");
  }
}

const validationProblem = (errors: FieldError[]): ProblemDetails => ({
  type: "/problems/validation-failed",
  title: "Validation failed",
  status: 400,
  errors,
});

export function toProblem(err: Error): ProblemDetails {
  // Request body does not match the schema → 400 with field errors
  if (err instanceof ZodError) {
    return validationProblem(
      err.issues.map((i) => ({
        path: i.path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message: i.message,
      }))
    );
  }
  if (err instanceof ValidationFailedError) {
    return validationProblem(err.errors);
  }

  // c.req.json() on a broken body
  if (err instanceof SyntaxError) {
    return {
      type: "/problems/invalid-json",
      title: "Invalid JSON",
      status: 400,
    };
  }

  // A check that does not exist (or belongs to someone else)
  if (err instanceof CheckNotFoundError) {
    return { ...BY_STATUS[404]!, status: 404, detail: "Check not found" };
  }
  
  // Thrown on purpose by middleware/routes: throw new HTTPException(401)
  if (err instanceof HTTPException) {
    const known = BY_STATUS[err.status];
    if (known) {
      return {
        ...known,
        status: err.status,
        // never leak the message of a server-side error
        ...(err.message && err.status < 500 ? { detail: err.message } : {}),
      };
    }
  }

  // Everything else is a bug: never leak details
  return { ...BY_STATUS[500]!, status: 500 };
}
