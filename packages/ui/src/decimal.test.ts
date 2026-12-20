import { describe, expect, test } from "vitest";
import { formatDecimal, parseDecimal, toDecimalText } from "./decimal";

describe("parseDecimal", () => {
  test.each([
    ["0,5", 0.5],
    ["0.5", 0.5],
    [" 30 ", 30],
    [",5", 0.5],
    ["+2", 2],
  ])("%s → %s", (s, n) => expect(parseDecimal(s)).toBe(n));

  test("vacío → null", () => expect(parseDecimal("  ")).toBeNull());
  test("basura → NaN", () => expect(parseDecimal("1,2,3")).toBeNaN());
  test("signo solo con signed", () => {
    expect(parseDecimal("-3")).toBeNaN();
    expect(parseDecimal("-3", { signed: true })).toBe(-3);
    expect(parseDecimal("−3", { signed: true })).toBe(-3);
  });
  test("miles: ambiguos sin grouping, aceptados con grouping", () => {
    expect(parseDecimal("6.400")).toBeNaN();
    expect(parseDecimal("6.400", { grouping: true })).toBe(6400);
    expect(parseDecimal("1.200.000", { grouping: true })).toBe(1_200_000);
    expect(parseDecimal("1.200,5", { grouping: true })).toBe(1200.5);
    expect(parseDecimal("1.20", { grouping: true })).toBeNaN();
    expect(parseDecimal("1.2000", { grouping: true })).toBeNaN();
    expect(parseDecimal("0,5", { grouping: true })).toBe(0.5);
  });
});

describe("formatDecimal", () => {
  test("es-CO con miles siempre y menos tipográfico", () => {
    expect(formatDecimal(6400)).toBe("6.400");
    expect(formatDecimal(1_200_000)).toBe("1.200.000");
    expect(formatDecimal(0.5)).toBe("0,5");
    expect(formatDecimal(-3)).toBe("−3");
    expect(formatDecimal(1.23456)).toBe("1,235");
    expect(formatDecimal(1.23456, { maxFractionDigits: 0 })).toBe("1");
  });
  test("ida y vuelta con parseDecimal grouping", () => {
    for (const n of [0, 7, 6400, 1_200_000, 18.5]) expect(parseDecimal(formatDecimal(n), { grouping: true })).toBe(n);
  });
});

test("toDecimalText", () => {
  expect(toDecimalText(18.5)).toBe("18,5");
  expect(toDecimalText(null)).toBe("");
  expect(parseDecimal(toDecimalText(0.25))).toBe(0.25);
});
