const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3000";

  // ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------
import type { components } from "@/lib/api/checker";

type ProblemDetails = components["schemas"]["ProblemDetails"];
export type FieldError = NonNullable<ProblemDetails["errors"]>[number];

export class ApiError extends Error {
  readonly errors: FieldError[];

  constructor(
    public readonly status: number,
    public readonly data: unknown,
  ) {
    const body = (data ?? {}) as Partial<ProblemDetails> & {
      message?: unknown; // old format, until every router is migrated
      error?: unknown;
      issues?: unknown;
    };

    const text = body.detail ?? body.title ?? body.message ?? body.error;
    super(typeof text === "string" ? text : `API error ${status}`);
    this.name = "ApiError";

    // `issues` is the old checker format, remove in phase 2
    const list = body.errors ?? body.issues;
    this.errors = Array.isArray(list) ? (list as FieldError[]) : [];
  }
}

// ---------------------------------------------------------------------------
// Base fetch wrapper
// ---------------------------------------------------------------------------

export async function fetchApi<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE}${path}`;

  const response = await fetch(url, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body);
  }

  return response.json() as Promise<T>;
}
