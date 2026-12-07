import { describe, expect, it } from "vitest";
import { classifySheetRow, matchSheetName, parsePlanilhaCsv, parseSheetDate, parseSheetMoney } from "../server/importers/planilha.ts";
import { breakEvenFee } from "../shared/forecast.ts";

// Linhas fictícias no formato da aba "Caixa AAAA".
const csv = [
  "Data,De,Para,Valor,Saldo Conta,Obs,,Total",
  "1-Jan,Saldo 2025,Conta,-545.06,-545.06,,,",
  "10-Feb,Zeca,Conta,105,100,,,",
  "10-Feb,Zeca,Conta,105,205,,,",
  '14-Mar,Conta,Fulano,"1,400.50",0,,,',
  "20-Mar,Conta,FUPE,180,0,,,",
].join("\n");

const athletes = [
  { id: 1, name: "José Carlos Silva", nickname: "Zeca", bankName: null },
  { id: 2, name: "Maria Oliveira", nickname: null, bankName: null },
];

describe("importador da planilha", () => {
  it("lê datas e valores em formatos de planilha", () => {
    expect(parseSheetDate("10-Feb", 2026)).toBe("2026-02-10");
    expect(parseSheetDate("5-fev", 2026)).toBe("2026-02-05");
    expect(parseSheetDate("05/02", 2026)).toBe("2026-02-05");
    expect(parseSheetMoney("1,604.10")).toBe(160410);
    expect(parseSheetMoney("1.604,10")).toBe(160410);
    expect(parseSheetMoney("40,00")).toBe(4000);
    expect(parseSheetMoney("-520.84")).toBe(-52084);
    expect(parseSheetMoney("$4,180.00")).toBe(418000);
  });

  it("define entrada ou saída pelo lado da Conta e separa linhas idênticas", () => {
    const rows = parsePlanilhaCsv(csv, 2026);
    expect(rows).toHaveLength(5);
    expect(rows[1]).toMatchObject({ date: "2026-02-10", counterpart: "Zeca", amountCents: 10500 });
    expect(rows[3]).toMatchObject({ counterpart: "Fulano", amountCents: -140050 });
    expect(rows[1]!.externalId).not.toBe(rows[2]!.externalId);
    expect(parsePlanilhaCsv(csv, 2026)[2]!.externalId).toBe(rows[2]!.externalId);
    expect(parsePlanilhaCsv(csv, 2027)[1]!.externalId).not.toBe(rows[1]!.externalId);
  });

  it("recusa arquivo que não é a aba Caixa", () => {
    expect(() => parsePlanilhaCsv("nome,email\na,b", 2026)).toThrow();
  });

  it("casa atleta por apelido e sugere a categoria", () => {
    expect(matchSheetName("Zeca", athletes)?.id).toBe(1);
    expect(matchSheetName("maria", athletes)?.id).toBe(2);
    const rows = parsePlanilhaCsv(csv, 2026);
    expect(classifySheetRow(rows[0]!, athletes).action).toBe("ignorar");
    expect(classifySheetRow(rows[1]!, athletes)).toMatchObject({ action: "importar", category: "mensalidade", userId: 1 });
    expect(classifySheetRow(rows[3]!, athletes).action).toBe("revisar");
    expect(classifySheetRow(rows[4]!, athletes)).toMatchObject({ action: "importar", category: "inscricao" });
  });
});

describe("mensalidade de equilíbrio", () => {
  it("divide o gasto pelos 10 meses e arredonda para cima de R$ 5", () => {
    // R$ 7.540 / 10 meses / 30 pagantes = R$ 25,13 → R$ 30
    expect(breakEvenFee(754000, 30, 1, 0)).toBe(3000);
  });
  it("dívida aumenta e saldo positivo reduz", () => {
    expect(breakEvenFee(754000, 30, 1, -400000)).toBeGreaterThan(breakEvenFee(754000, 30, 1, 0));
    expect(breakEvenFee(754000, 30, 1, 754000)).toBe(0);
  });
  it("sem pagantes, não divide por zero", () => {
    expect(breakEvenFee(754000, 0, 1, 0)).toBe(0);
  });
});
