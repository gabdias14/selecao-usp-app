import { describe, expect, it } from "vitest";
import { matchAthlete, parseBrl, parsePicPayCsv } from "../server/importers/picpay.ts";

// Linhas fictícias no formato exato do CSV do PicPay (com BOM e sinal de menos unicode).
const csv = [
  '\uFEFFdata,hora,tipo,"origem / destino",valor,"forma de pagamento"',
  '2026-10-13,08:08,"Pix recebido","MARIA S OLIVEIRA","+R$ 105,00",',
  '2026-10-19,12:35,"Pix enviado","FULANO TECNICO","\u2212R$ 1.400,00","Com saldo"',
  '2026-10-19,12:35,"Pix enviado","FULANO TECNICO","\u2212R$ 1.400,00","Com saldo"',
].join("\n");

describe("importador PicPay", () => {
  it("converte valores com sinal unicode e milhar", () => {
    expect(parseBrl("\u2212R$ 1.400,00")).toBe(-140000);
    expect(parseBrl("+R$ 35,00")).toBe(3500);
  });

  it("lê as linhas e gera ids distintos para Pix idênticos", () => {
    const rows = parsePicPayCsv(csv);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ date: "2026-10-13", type: "Pix recebido", counterpart: "MARIA S OLIVEIRA", amountCents: 10500 });
    expect(rows[1]!.externalId).not.toBe(rows[2]!.externalId);
    expect(parsePicPayCsv(csv)[2]!.externalId).toBe(rows[2]!.externalId); // estável entre importações
  });

  it("recusa arquivo que não é extrato", () => {
    expect(() => parsePicPayCsv("nome,email\na,b")).toThrow();
  });

  it("casa atleta por nome no banco ou primeiro+último nome", () => {
    const athletes = [
      { id: 1, name: "Maria Oliveira", bankName: null },
      { id: 2, name: "João Kim", bankName: "JOAO K F DE MELO" },
    ];
    expect(matchAthlete("MARIA S OLIVEIRA", athletes)?.id).toBe(1);
    expect(matchAthlete("João K F de Melo", athletes)?.id).toBe(2);
    expect(matchAthlete("PESSOA DESCONHECIDA", athletes)).toBeNull();
  });
});
