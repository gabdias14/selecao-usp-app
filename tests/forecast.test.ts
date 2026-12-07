import { describe, expect, it } from "vitest";
import { FORECAST_2027, lineTotal, sumMonths } from "../shared/forecast.ts";

describe("previsão 2027", () => {
  it("cada item tem os 12 meses", () => {
    for (const l of FORECAST_2027) expect(l.months).toHaveLength(12);
  });

  it("total mês a mês bate com a soma dos itens", () => {
    const byMonth = sumMonths(FORECAST_2027).reduce((s, v) => s + v, 0);
    const byLine = FORECAST_2027.reduce((s, l) => s + lineTotal(l), 0);
    expect(byMonth).toBe(byLine);
    expect(byLine).toBe(7_540_00); // 4.000 + 1.500 + 1.080 + 960
  });
});
