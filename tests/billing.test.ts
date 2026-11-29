import { describe, expect, it } from "vitest";
import { allocatePayments, dueDateFor, reminderStage } from "../shared/billing.ts";

const ch = (id: number, dueDate: string, amountCents = 3500, extra = {}) => ({ id, dueDate, amountCents, ...extra });

describe("allocatePayments (FIFO)", () => {
  const charges = [ch(3, "2026-12-10"), ch(1, "2026-10-10"), ch(2, "2026-11-10")];

  it("um Pix de 6 meses quita tudo e sobra crédito", () => {
    const a = allocatePayments(charges, 21000, "2026-12-01");
    expect(a.items.map((i) => i.status)).toEqual(["paga", "paga", "paga"]);
    expect(a.creditCents).toBe(21000 - 3 * 3500);
    expect(a.owedCents).toBe(0);
  });

  it("paga a mais antiga primeiro e marca atraso pela data", () => {
    const a = allocatePayments(charges, 5000, "2026-11-20");
    expect(a.items.map((i) => [i.charge.id, i.status])).toEqual([
      [1, "paga"],
      [2, "atrasada"],
      [3, "aberta"],
    ]);
    expect(a.items[1]!.coveredCents).toBe(1500);
    expect(a.owedCents).toBe(2000 + 3500);
    expect(a.overdueCount).toBe(1);
  });

  it("'já paguei' vira informada e não conta como atraso", () => {
    const a = allocatePayments([ch(1, "2026-10-10", 3500, { informedAt: "2026-10-11" })], 0, "2026-11-01");
    expect(a.items[0]!.status).toBe("informada");
    expect(a.overdueCount).toBe(0);
  });

  it("ignora cobranças canceladas", () => {
    const a = allocatePayments([ch(1, "2026-10-10", 3500, { cancelled: true })], 0, "2026-11-01");
    expect(a.items).toHaveLength(0);
  });
});

describe("datas", () => {
  it("vencimento respeita fevereiro", () => {
    expect(dueDateFor("2027-02", 30)).toBe("2027-02-28");
    expect(dueDateFor("2026-12", 10)).toBe("2026-12-10");
  });

  it("estágios de lembrete", () => {
    expect(reminderStage("2026-12-10", "2026-12-07")).toBe("aviso");
    expect(reminderStage("2026-12-10", "2026-12-10")).toBe("vence_hoje");
    expect(reminderStage("2026-12-10", "2026-12-11")).toBe("atrasada");
    expect(reminderStage("2026-12-10", "2026-12-12")).toBeNull();
    expect(reminderStage("2026-12-10", "2026-12-17")).toBe("atrasada_7");
  });
});
