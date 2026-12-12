import type { ErrorHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { baseLogger } from "./logger.js";
import { toProblem } from "../errors/problem.js";

const logger = baseLogger.child({ name: "error-handler" });

export const errorHandler: ErrorHandler = (err, c) => {
  const problem = toProblem(err);
  if (problem.status >= 500) {
    logger.error(
      { err, path: c.req.path, method: c.req.method },
      "Unhandled request error"
    );
  }
  return c.body(
    JSON.stringify(problem),
    problem.status as ContentfulStatusCode,
    {
      "Content-Type": "application/problem+json",
    }
  );
};
