import { describe, it, expect } from "vitest";
import {
  answersSchema,
  saveAnswersSchema,
} from "../../src/services/checker/checkerValidation.js";
import {
  SectorValues,
  OperatingPatternValues,
} from "../../src/services/checker/evaluate.js";

const uuid = "123e4567-e89b-42d3-a456-426614174000";

describe("checker validation (generated from checker.yaml)", () => {
  describe("answers", () => {
    it.each([
      ["unknown field", { foo: 1 }],
      [
        "unknown field next to a valid one",
        { sector: SectorValues[0], foo: 1 },
      ],
      ["unknown enum value", { sector: "nope" }],
      ["negative number", { areaSqm: -1 }],
      ["float for integer", { areaSqm: 1.5 }],
      ["string for number", { areaSqm: "80" }],
      ["string for boolean", { isStationary: "true" }],
      ["null value", { areaSqm: null }],
    ])("rejects %s", (_label, input) => {
      expect(answersSchema.safeParse(input).success).toBe(false);
    });

    it("rejects input that is not an object", () => {
      expect(answersSchema.safeParse("x").success).toBe(false);
      expect(answersSchema.safeParse(null).success).toBe(false);
    });

    it("accepts empty answers", () => {
      expect(answersSchema.safeParse({}).success).toBe(true);
    });

    it.each(SectorValues)("accepts the sector %s", (sector) => {
      expect(answersSchema.safeParse({ sector }).success).toBe(true);
    });

    it("keeps every known field unchanged", () => {
      const input = {
        sector: SectorValues[0],
        operatingPattern: OperatingPatternValues[0],
        areaSqm: 0,
        personCount: 10,
        isStationary: true,
        usesLoudMusic: false,
      };
      expect(answersSchema.parse(input)).toEqual(input);
    });
  });

  describe("save request", () => {
    it.each([
      ["missing answers", {}],
      ["extra key", { answers: {}, extra: 1 }],
      ["unknown field inside answers", { answers: { foo: 1 } }],
      ["invalid value inside answers", { answers: { areaSqm: -1 } }],
      ["checkId that is not a uuid", { answers: {}, checkId: "123" }],
    ])("rejects %s", (_label, input) => {
      expect(saveAnswersSchema.safeParse(input).success).toBe(false);
    });

    it("accepts answers with and without checkId", () => {
      expect(saveAnswersSchema.safeParse({ answers: {} }).success).toBe(true);
      expect(
        saveAnswersSchema.safeParse({ answers: {}, checkId: uuid }).success
      ).toBe(true);
    });
  });
});
