// orchestriert: session starten, state laden, patchen, evaluate, loading/error states

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../api/checkerApi";
import {ApiError} from "@/services/api"
import { SavedCheck } from "../api/checkerApi";


type Status = "idle" | "loading" | "ready" | "saving" | "evaluating" | "error";

type FieldErrors = Record<string, string>;

function pathToFieldKey(path?: (string | number)[]) {
  if (!path || path.length === 0) return "";
  return path
    .filter((part) => part !== "answers")
    .map(String)
    .join(".");
}

function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ApiError) || error.errors.length === 0) return {};

  const out: FieldErrors = {};

  for (const e of error.errors) {
    const key = pathToFieldKey(e.path);
    if (!key) continue;
    if (!out[key]) out[key] = e.message;
  }

  return out;
}

function isNoSessionError(error: unknown) {
  if (!(error instanceof ApiError)) return false;

  // adjust to your actual ApiError shape
  return error.status === 404 || error.status == 401;
}

export function useComplianceChecker() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [state, setState] = useState<api.CheckerState | null>(null);

  const [myChecks, setMyChecks] = useState<SavedCheck[]>([]);
  const [showChecksList, setShowChecksList] = useState(false);
  const [stateVersion, setStateVersion] = useState(0);

  const answers = useMemo(
    () => (state?.answers ?? {}) as api.CheckerAnswers,
    [state],
  );
  const clearErrors = useCallback(() => {
    setError(null);
    setFieldErrors({});
  }, []);

  const init = useCallback(async () => {
    clearErrors();
    setStatus("loading");

    // anonyme session vorhanden? -> direkt laden
    try {
      const existing = await api.getState();
      setState(existing);
      
      // Fertig ausgewertete Session + eingeloggt: Liste statt letztem Ergebnis zeigen
      if (existing.status === "finished") {
        try {
          const list = await api.getMyChecks();
          if (list.length > 0) {
            setMyChecks(list);
            setShowChecksList(true);
          }
        } catch {
          // nicht eingeloggt -> anonymes Ergebnis wie bisher
        }
      }

      setStatus("ready");
      setStateVersion((v) => v + 1);
      return existing;
    } catch (e: unknown) {
      if (!isNoSessionError(e)) {
        const message =
          e instanceof Error ? e.message : "Failed to initialize session";
        setError(message);
        setStatus("error");
        throw e;
      }
    }
    // keine Session, aber eingeloggt mit bisherigen Checks -> Liste anzeige
    try {
      const list = await api.getMyChecks();
      if (list.length > 0) {
        setMyChecks(list);
        setShowChecksList(true);
        setStatus("ready");
        return;
      }
    } catch {
      // Nicht eingeloggt -> weiter
    }

    // nichts gefunden -> neue Session
    try {
      const fresh = await api.createSession();
      setState(fresh);
      setStatus("ready");
      setStateVersion((v) => v + 1);
      return fresh;
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : "Failed to start session";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [clearErrors]);

  useEffect(() => {
    void init();
  }, [init]);

  const start = useCallback(async () => {
    clearErrors();
    setStatus("loading");

    try {
      const fresh = await api.createSession();
      setState(fresh);
      setStatus("ready");
      return fresh;
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : "Failed to start session";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [clearErrors]);

  const saveAnswers = useCallback(
    async (patch: Partial<api.CheckerAnswers>) => {
      if (!state) {
        const err = new Error("No active checker state");
        setError(err.message);
        setStatus("error");
        throw err;
      }

      clearErrors();
      setStatus("saving");

      const previousState = state;

      const fullAnswers = {
        ...(state.answers ?? {}),
        ...patch,
      } as api.CheckerAnswers;

      setState((prev) =>
        prev
          ? {
              ...prev,
              answers: fullAnswers,
              status: "draft",
              result: null,
            }
          : prev,
      );

      try {
        const next = await api.saveAnswers(fullAnswers);
        setState(next);
        setStatus("ready");
        return next;
      } catch (e: unknown) {
        setState(previousState);
        setFieldErrors(extractFieldErrors(e));
        const message = e instanceof Error ? e.message : "Failed to save";
        setError(message);
        setStatus("error");
        throw e;
      }
    },
    [state, clearErrors],
  );

  const runEvaluate = useCallback(async () => {
    if (!state) {
      const err = new Error("No active checker state");
      setError(err.message);
      setStatus("error");
      throw err;
    }

    clearErrors();
    setStatus("evaluating");
    try {
      const result = await api.evaluate();
      const next = await api.getState();
      setState(next);
      setStatus("ready");
      return result;
    } catch (e: unknown) {
      setFieldErrors(extractFieldErrors(e));
      const message = e instanceof Error ? e.message : "Failed to evaluate";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [state, clearErrors]);

  const refresh = useCallback(async () => {
    clearErrors();
    setStatus("loading");
    try {
      const next = await api.getState();
      setState(next);
      setStatus("ready");
      return next;
    } catch (e: unknown) {
      setFieldErrors(extractFieldErrors(e));
      const message = e instanceof Error ? e.message : "Failed to load state";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [clearErrors]);

  const restart = useCallback(async () => {
    clearErrors();
    setStatus("loading");
    try {
      await api.deleteSession();
    } catch {
      //No active session -ok go on
      //console.error("Failed to delete session", e);
    }
    setState(null);
    setShowChecksList(false);
    setMyChecks([]);

    try {
      const fresh = await api.createSession();
      setState(fresh);
      setStatus("ready");
      return fresh;
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : "Failed to restart session";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [clearErrors]);

  const clearFieldError = useCallback((field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const resumeCheck = useCallback(
    async (check: SavedCheck) => {
      clearErrors();
      setStatus("loading");
      setShowChecksList(false);

      try {
        await api.createSession();
        const restored = await api.saveAnswers(check.formData, check.id);
        setState(restored);
        setStatus("ready");
        setStateVersion((v) => v + 1);
        return restored;
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : "Failed to restore";
        setError(message);
        setStatus("error");
        throw e;
      }
    },
    [clearErrors],
  );

  const startFresh = useCallback(async () => {
    setShowChecksList(false);
    setMyChecks([]);
    clearErrors();
    setStatus("loading");

    try {
      // alte (fertige) Session verwerfen, sonst kommt sie unverändert zurück
      await api.deleteSession().catch(() => undefined);
      const fresh = await api.createSession();
      setState(fresh);
      setStatus("ready");
      setStateVersion((v) => v + 1);
      return fresh;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to start";
      setError(message);
      setStatus("error");
      throw e;
    }
  }, [clearErrors]);

  const getFieldError = useCallback(
    (field: string) => fieldErrors[field] ?? null,
    [fieldErrors],
  );

  return {
    status,
    error,
    fieldErrors,
    state,
    answers,
    start,
    saveAnswers,
    runEvaluate,
    refresh,
    restart,
    clearErrors,
    clearFieldError,
    getFieldError,
    myChecks,
    resumeCheck,
    startFresh,
    showChecksList,
    stateVersion,
  };
}
