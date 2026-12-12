import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import { validateSession } from "../utils/session.js";
import type { Variables } from "../types/hono.js";
import { HTTPException } from "hono/http-exception";

// sits between request and the route

export async function authMiddleware(
  c: Context<{ Variables: Variables }>,
  next: Next
) {
  //1. reads out session_id from cookie
  const sessionId = getCookie(c, "session_id");

  if (!sessionId) {
    throw new HTTPException(401);
  }

  // 2. checks if session is valid
  const session = await validateSession(sessionId);

  if (!session) {
    throw new HTTPException(401);
  }

  // 3. Safes userId & sessionId in context, so routes can access them via 'c.get("userId")'
  c.set("userId", session.userId);
  c.set("sessionId", sessionId);

  await next();
}
