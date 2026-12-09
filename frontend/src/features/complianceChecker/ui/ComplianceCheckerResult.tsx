"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { useComplianceChecker } from "../hooks/useComplianceChecker";
import ResultView from "./ResultView";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Text } from "@/components/typography/Text";
import { Locale } from "@/i18n/locales";
import { href } from "@/navigation/nav";
import * as api from "../api/checkerApi";

export default function ComplianceCheckerResult() {
  const router = useRouter();
  const locale = useLocale();
  const actions = useTranslations("common.actions");
  const statusT = useTranslations("common.labels.status");

  const [isRestarting, setIsRestarting] = useState(false);
  const hasTriedRefresh = useRef(false);

  const searchParams = useSearchParams();
  const checkId = searchParams.get("check");
  const [loadedCheck, setLoadedCheck] = useState<api.SavedCheck | null>(null);

  const { status, state, error, refresh, restart } = useComplianceChecker();

  // result: either from active session or from saved check in db
  // Ergebnis eines gespeicherten Checks (aus der Liste) hat Vorrang
  const result = checkId ? loadedCheck?.result ?? null : state?.result ?? null;

  // 1) load saved checks (only if ?check=<id> in url)
  useEffect(()=>{
    if (!checkId) return;

  api
    .getMyCheck(checkId)
    .then((check) => {
      if (check.result) setLoadedCheck(check);
      else router.replace(href(locale as Locale, "complianceChecker"));
    })
    .catch(() => router.replace(href(locale as Locale, "complianceChecker")));
  }, [checkId, router, locale]);

  // 2) for current session
  useEffect(() => {
    if (checkId) return; // saved checks are loaded in 1)
    if (isRestarting) return;
    if (status !== "ready") return;

    //show saved result
    if (result) return;

    if (!state) return;

    if (state.status !== "finished") {
      router.replace(href(locale as Locale, "complianceChecker"));
      return;
    }

    if (!state.result && !hasTriedRefresh.current) {
      hasTriedRefresh.current = true;
      void refresh();
      return;
    }

    if (!state.result && hasTriedRefresh.current) {
      router.replace(href(locale as Locale, "complianceChecker"));
    }
  }, [checkId, isRestarting, status, state, result, refresh, router, locale]);

  async function handleRestart() {
    setIsRestarting(true);

    try {
      await restart();
      router.replace(href(locale as Locale, "complianceChecker"));
    } finally {
      setIsRestarting(false);
    }
  }

  async function handleEdit() {
    // Result-State hat die Antworten — neue Session mit diesen Antworten starten
    const answers = loadedCheck?.formData ?? state?.answers;
    if (!answers) return;

    try {
      await api.createSession();
      await api.saveAnswers(answers as api.CheckerAnswers, loadedCheck?.id);
      router.replace(href(locale as Locale, "complianceChecker") + "?edit=true");
    } catch (err) {
      console.error("Failed to edit", err);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <Card
          variant="subtle"
          className="gap-2 border-red-300 bg-red-50 p-4 hover:translate-y-0"
        >
          <Text size="sm" className="mt-0 text-red-800">
            {error}
          </Text>
        </Card>

        <div className="mt-6">
          <Button type="button" variant="previous" onClick={() => router.back()}>
            {actions("navigation.back")}
          </Button>
        </div>
      </div>
    );
  }

  if (!result || status === "loading" || status === "evaluating" || isRestarting) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <Card variant="subtle" className="p-4 hover:translate-y-0">
          <Text size="sm" tone="muted" className="mt-0">
            {statusT("loading")}
          </Text>
        </Card>
      </div>
    );
  }

  return (
    <ResultView
      result={result}
      onRestart={handleRestart}
      restartDisabled={isRestarting}
      onEdit={handleEdit}
    />
  );
}