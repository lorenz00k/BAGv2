import { Hono } from "hono";
import type { Context } from "hono";
import type { Variables } from "../types/hono.js";
import { persistCheck } from "../services/checker/persistCheck.js";

import {
  createSid,
  hashSid,
  readSid,
  setSidCookie,
  clearSidCookie,
  computeExpiresAt,
} from "../utils/checkerSession.js";

import { evaluate } from "../services/checker/evaluate.js";
import {
  answersSchema,
  saveAnswersSchema,
  normalizeAnswers,
  validateRequiredAnswers,
} from "../services/checker/checkerValidation.js";

import {
  type CheckerSessionRow,
  createDraftSession,
  deleteSessionById,
  findSessionBySidHash,
  finishSessionEvaluation,
  isExpired,
  replaceSessionAnswers,
  toState,
  touchSession,
} from "../services/checker/checkerSessionRepo.js";
import { getUserIdFromSession } from "../utils/session.js";
import { getCookie } from "hono/cookie";
import { ValidationFailedError } from "../errors/problem.js";
import { HTTPException } from "hono/http-exception";

// Wizard and evaluation. Also for anonymous sessions

const checkerRouter = new Hono<{ Variables: Variables }>();

function expectRow<T>(row: T | null | undefined): T {
  if (!row) {
    throw new Error("Expected a row but the database returned none");
  }
  return row;
}

async function requireActiveSession(
  c: Context
): Promise<{ sid: string; sidHash: string; row: CheckerSessionRow }> {
  const sid = readSid(c);
  if (!sid) {
    throw new HTTPException(401, { message: "Missing session cookie" });
  }

  const sidHash = hashSid(sid);
  const row = await findSessionBySidHash(sidHash);

  if (!row) {
    throw new HTTPException(404, { message: "Session not found" });
  }

  if (isExpired(row.expiresAt)) {
    await deleteSessionById(row.id);
    clearSidCookie(c);
    throw new HTTPException(404, { message: "Session expired" });
  }

  return { sid, sidHash, row };
}

// POST /api/checker/session
checkerRouter.post("/session", async (c) => {
  const sid = readSid(c);

  if (sid) {
    const sidHash = hashSid(sid);
    const existing = await findSessionBySidHash(sidHash);

    if (existing && !isExpired(existing.expiresAt)) {
      const updated = expectRow(
        await touchSession(existing.id, computeExpiresAt())
      );

      setSidCookie(c, sid);
      return c.json(toState(updated), 200);
    }
  }

  const newSid = createSid();
  const sidHash = hashSid(newSid);
  const created = expectRow(
    await createDraftSession(sidHash, computeExpiresAt())
  );

  setSidCookie(c, newSid);
  return c.json(toState(created), 200);
});

// GET /api/checker/state
checkerRouter.get("/state", async (c) => {
  const { row } = await requireActiveSession(c);

  return c.json(toState(row), 200);
});

// PUT /api/checker/answers
checkerRouter.put("/answers", async (c) => {
  const { row } = await requireActiveSession(c);

  const body = await c.req.json();
  const data = saveAnswersSchema.parse(body);

  const normalizedAnswers = normalizeAnswers(data.answers);
  const updated = expectRow(
    await replaceSessionAnswers(row.id, normalizedAnswers, computeExpiresAt())
  );

  //save also for logged in users
  const sessionId = getCookie(c, "session_id");
  if (sessionId) {
    const userId = await getUserIdFromSession(sessionId);
    if (userId) {
      await persistCheck({
        userId,
        sessionId: row.id,
        linkedCheckId: row.checkId,
        requestedCheckId: data.checkId,
        formData: normalizedAnswers,
        result: null,
      });
    }
  }

  return c.json(toState(updated), 200);
});

// POST /api/checker/evaluate
checkerRouter.post("/evaluate", async (c) => {
  const { row } = await requireActiveSession(c);

  const normalizedAnswers = normalizeAnswers(
    answersSchema.parse(row.answers ?? {})
  );

  const issues = validateRequiredAnswers(normalizedAnswers);
  if (issues.length > 0) {
    throw new ValidationFailedError(issues);
  }

  const result = evaluate(normalizedAnswers);

  const updated = expectRow(
    await finishSessionEvaluation(
      row.id,
      normalizedAnswers,
      result,
      computeExpiresAt()
    )
  );

  //save also for logged in users
  const sessionId = getCookie(c, "session_id");
  if (sessionId) {
    const userId = await getUserIdFromSession(sessionId);
    if (userId) {
      await persistCheck({
        userId,
        sessionId: row.id,
        linkedCheckId: row.checkId,
        formData: normalizedAnswers,
        result,
      });
    }
  }
  return c.json(updated.result ?? result, 200);
});

// DELETE /api/checker/session
checkerRouter.delete("/session", async (c) => {
  const sid = readSid(c);
  if (!sid) {
    throw new HTTPException(401, { message: "Missing session cookie" });
  }

  const sidHash = hashSid(sid);
  const existing = await findSessionBySidHash(sidHash);

  if (existing) {
    await deleteSessionById(existing.id);
  }

  clearSidCookie(c);
  return c.body(null, 204);
});

export default checkerRouter;
