import { describe, expect, it } from "vitest";
import { crc16, pixPayload } from "../shared/pix.ts";

describe("pix", () => {
  it("calcula o CRC16-CCITT do padrão (vetor '123456789' = 29B1)", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("monta um BR Code válido com valor e CRC no fim", () => {
    const code = pixPayload({ key: "time@exemplo.com", name: "Seleção USP Handebol", city: "São Paulo", amountCents: 3500, txid: "SEL-12" });
    expect(code.startsWith("000201")).toBe(true);
    expect(code).toContain("0014br.gov.bcb.pix");
    expect(code).toContain("540535.00");
    expect(code).toContain("6009SAO PAULO");
    expect(code).toContain("SELECAO USP HANDEBOL");
    expect(code).toContain("0505SEL12");
    const body = code.slice(0, -4);
    expect(code.slice(-4)).toBe(crc16(body));
  });

  it("sem valor, omite o campo 54 (atleta digita)", () => {
    expect(pixPayload({ key: "x", name: "A", city: "B" })).not.toContain("5405");
  });
});
