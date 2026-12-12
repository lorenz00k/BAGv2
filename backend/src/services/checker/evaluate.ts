import {
  determineGfvoCategory,
  isOperatingWindowCompliant,
} from "../compliance/gfvo-rules.js";
import {
  checkCategoryConditions,
  checkExclusions,
} from "../compliance/exclusion-checker.js";
import { toComplianceInput } from "./toComplianceInput.js";

import type { z } from "zod";
import {
  zSector,
  zHospitalitySubtype,
  zWorkshopSubtype,
  zOperatingPattern,
  type zCheckerAnswers,
  type zCheckerResult,
  type zClassificationKey,
  type zGfvoCategoryKey,
  type zReasonKey,
} from "../../generated/zod.gen.js";

export type CheckerAnswers = z.infer<typeof zCheckerAnswers>;
export type CheckerResult = z.infer<typeof zCheckerResult>;
export type ClassificationKey = z.infer<typeof zClassificationKey>;
export type ReasonKey = z.infer<typeof zReasonKey>;
export type GfvoCategoryKey = z.infer<typeof zGfvoCategoryKey>;
export type NextStepKey = CheckerResult["nextSteps"][number];
export type DocumentHintKey = CheckerResult["documentHints"][number];
export type AuthorityHintKey = CheckerResult["authorityHint"];

export const SectorValues = zSector.options;
export const HospitalitySubtypeValues = zHospitalitySubtype.options;
export const WorkshopSubtypeValues = zWorkshopSubtype.options;
export const OperatingPatternValues = zOperatingPattern.options;

const RULES_VERSION = "2026-11";

function pickNextSteps(classification: ClassificationKey): NextStepKey[] {
  switch (classification) {
    case "freistellungGFVO":
      return ["noActionRequired"];
    case "needsPermit":
      return ["contactMA36", "prepareDocuments"];
    case "individualAssessment":
      return ["contactMA36", "consultExpert"];
    case "noFacility":
      return ["noActionRequired"];
  }
}

function pickDocumentHints(
  classification: ClassificationKey,
  a: CheckerAnswers
): DocumentHintKey[] {
  if (
    classification === "freistellungGFVO" ||
    classification === "noFacility"
  ) {
    return [];
  }

  const docs: DocumentHintKey[] = ["floorplan", "operatingDescription"];
  if (a.hasExternalVentilation) docs.push("ventilationConcept");
  if (a.expectedImpairments) docs.push("fireProtectionReport");
  return docs;
}

function pickAuthorityHint(
  classification: ClassificationKey
): AuthorityHintKey {
  return classification === "freistellungGFVO" ||
    classification === "noFacility"
    ? "none"
    : "ma36";
}

/** Kategorien, bei denen die Freistellung nicht von den Öffnungszeiten abhängt (§ 1 Abs. 2 Schlussteil) */
const CLOSING_HOURS_NOTE_CATEGORIES: ReadonlySet<GfvoCategoryKey> = new Set([
  "accommodation",
  "iceSalon",
  "textilePickup",
]);

export function evaluate(a: CheckerAnswers): CheckerResult {
  const input = toComplianceInput(a);

  const build = (
    classification: ClassificationKey,
    reasons: ReasonKey[],
    gfvoCategory: GfvoCategoryKey | null
  ): CheckerResult => ({
    classification,
    reasons,
    gfvoCategory,
    nextSteps: pickNextSteps(classification),
    documentHints: pickDocumentHints(classification, a),
    authorityHint: pickAuthorityHint(classification),
    rulesVersion: RULES_VERSION,
  });

  // 1) Kein Betrieb im Sinne der GewO
  if (a.isStationary === false || a.isOnlyTemporary === true) {
    return build("noFacility", ["noFacilityDefinition"], null);
  }

  // 2) Infrastruktur / genehmigte Gesamtanlage (Z 12, Z 13): die Genehmigung
  //    des Standorts können wir nicht prüfen → Einzelfallprüfung
  if (a.locatedInInfrastructureSite || a.locatedInApprovedComplex) {
    const locationCategory =
      determineGfvoCategory({
        locatedInInfrastructureSite: input.locatedInInfrastructureSite,
        locatedInApprovedComplex: input.locatedInApprovedComplex,
        areaSqm: input.areaSqm,
      }) ?? null;
    return build(
      "individualAssessment",
      ["individualAssessment"],
      locationCategory
    );
  }

  const category = determineGfvoCategory(input) ?? null;

  // 3) Belästigungen zu erwarten → vermutlich genehmigungspflichtig
  if (a.expectedImpairments) {
    return build("needsPermit", ["expectedImpairments"], category);
  }

  // 4) Kein GFVO-Sektor → Einzelfallprüfung
  const conditionReasons = checkCategoryConditions(input);
  if (category === null && conditionReasons.length === 0) {
    return build("individualAssessment", ["individualAssessment"], null);
  }

  // 5) Ausschließungsgründe (§ 2) und verletzte Bedingungen → Genehmigung
  const blocking = [...checkExclusions(input).reasonKeys, ...conditionReasons];
  const outsideWindow = !isOperatingWindowCompliant(
    input,
    category ?? undefined
  );

  if (blocking.length > 0) {
    return build(
      "needsPermit",
      outsideWindow ? [...blocking, "operatingHours"] : blocking,
      category
    );
  }

  // 6) Nur die Öffnungszeiten sprechen gegen die Freistellung → Einzelfallprüfung
  if (outsideWindow) {
    return build("individualAssessment", ["operatingHours"], category);
  }

  // 7) Freigestellt. Öffnungszeiten sind hier neutral, aber Sperrstunden
  //    (§ 113 GewO) und Lieferzeiten gelten weiter.
  const reasons: ReasonKey[] = ["freistellungSummary"];
  if (
    category !== null &&
    CLOSING_HOURS_NOTE_CATEGORIES.has(category) &&
    a.operatingPattern !== "gfvoWindow"
  ) {
    reasons.push("closingHoursNote");
  }
  return build("freistellungGFVO", reasons, category);
}
