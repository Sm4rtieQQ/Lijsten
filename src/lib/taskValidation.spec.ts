import { describe, expect, it } from "vitest";

import {
  TASK_DESCRIPTION_MAX,
  TASK_DESCRIPTION_TOO_LONG,
  TASK_NAME_MAX,
  TASK_NAME_REQUIRED,
  TASK_NAME_TOO_LONG,
  normalizeTaskDescription,
  normalizeTaskName,
} from "./taskValidation";

describe("normalizeTaskName — naam 1–160 tekens, getrimd (LST-0039)", () => {
  it("trimt en accepteert 1 tot en met 160 tekens", () => {
    expect(normalizeTaskName("  Tandarts bellen ")).toEqual({
      ok: true,
      value: "Tandarts bellen",
    });
    expect(normalizeTaskName("x".repeat(TASK_NAME_MAX))).toMatchObject({
      ok: true,
    });
  });

  it("weigert een lege naam en een naam langer dan 160 tekens", () => {
    expect(normalizeTaskName("   ")).toEqual({
      ok: false,
      error: TASK_NAME_REQUIRED,
    });
    expect(normalizeTaskName("x".repeat(TASK_NAME_MAX + 1))).toEqual({
      ok: false,
      error: TASK_NAME_TOO_LONG,
    });
  });

  it("telt tekens zoals Postgres (code points), niet UTF-16-eenheden", () => {
    // Een emoji is 2 UTF-16-eenheden maar 1 teken voor `char_length`.
    expect(normalizeTaskName("😀".repeat(TASK_NAME_MAX))).toMatchObject({
      ok: true,
    });
    expect(normalizeTaskName("😀".repeat(TASK_NAME_MAX + 1))).toMatchObject({
      ok: false,
    });
  });
});

describe("normalizeTaskDescription — optioneel, hooguit 2000 tekens", () => {
  it("leeg of alleen spaties wordt null", () => {
    expect(normalizeTaskDescription(undefined)).toEqual({
      ok: true,
      value: null,
    });
    expect(normalizeTaskDescription(null)).toEqual({ ok: true, value: null });
    expect(normalizeTaskDescription(" \n ")).toEqual({ ok: true, value: null });
  });

  it("trimt de randen en houdt regels binnenin", () => {
    expect(normalizeTaskDescription("\n regel 1\nregel 2 ")).toEqual({
      ok: true,
      value: "regel 1\nregel 2",
    });
  });

  it("weigert meer dan 2000 tekens", () => {
    expect(
      normalizeTaskDescription("x".repeat(TASK_DESCRIPTION_MAX)),
    ).toMatchObject({ ok: true });
    expect(
      normalizeTaskDescription("x".repeat(TASK_DESCRIPTION_MAX + 1)),
    ).toEqual({ ok: false, error: TASK_DESCRIPTION_TOO_LONG });
  });
});
