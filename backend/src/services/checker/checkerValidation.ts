import type { z } from "zod";
import {
  zCheckerAnswers,
  zCheckerAnswersSaveRequest,
} from "../../generated/zod.gen.js";
import type { CheckerAnswers } from "./evaluate.js";

export const answersSchema = zCheckerAnswers;
export const saveAnswersSchema = zCheckerAnswersSaveRequest;
export type ValidatedCheckerAnswers = z.infer<typeof answersSchema>;

export type ValidationIssue = {
  path: [string, string];
  message: string;
};

export function normalizeAnswers(answers: CheckerAnswers): CheckerAnswers {
  const next: CheckerAnswers = { ...answers };

  if (next.sector !== "gastronomyHotel") {
    delete next.hospitalitySubtype;
  }

  if (next.sector !== "workshop") {
    delete next.workshopSubtype;
  }

  const needsAccommodationDetails =
    next.sector === "accommodation" ||
    next.hospitalitySubtype === "beherbergung";

  if (!needsAccommodationDetails) {
    delete next.bedCount;
    delete next.hasOtherResidents;
    delete next.hasWellnessFacilities;
    delete next.servesFullMeals;
  }

  return next;
}

function isMissing(value: unknown) {
  if (typeof value === "string") return value.length === 0;
  if (typeof value === "number") return !Number.isFinite(value);
  if (typeof value === "boolean") return false;
  return value === undefined || value === null;
}

export function validateRequiredAnswers(
  answers: CheckerAnswers
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const requireField = (key: keyof CheckerAnswers, message = "Required") => {
    if (isMissing(answers[key])) {
      issues.push({ path: ["answers", String(key)], message });
    }
  };

  requireField("sector");
  requireField("areaSqm");
  requireField("personCount");
  requireField("isStationary");
  requireField("isOnlyTemporary");

  if (answers.sector === "gastronomyHotel") {
    requireField("hospitalitySubtype");
  }

  if (answers.sector === "workshop") {
    requireField("workshopSubtype");
  }

  const needsAccommodationDetails =
    answers.sector === "accommodation" ||
    answers.hospitalitySubtype === "beherbergung";

  if (needsAccommodationDetails) {
    requireField("bedCount");
    requireField("hasOtherResidents");
    requireField("hasWellnessFacilities");
    requireField("servesFullMeals");
  }

  requireField("zoningClarified");
  requireField("buildingConsentPresent");
  requireField("operatingPattern");
  requireField("hasExternalVentilation");
  requireField("storesRegulatedHazardous");
  requireField("storesLabelledHazardous");
  requireField("usesLoudMusic");
  requireField("ippcOrSevesoRelevant");
  requireField("expectedImpairments");
  requireField("locatedInInfrastructureSite");
  requireField("locatedInApprovedComplex");
  requireField("existingPermitHistory");

  return issues;
}
