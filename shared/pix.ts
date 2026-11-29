/**
 * Pix "copia e cola" estático (BR Code, padrão EMV do Banco Central).
 * Funciona com qualquer chave Pix de pessoa física, sem taxa e sem gateway.
 */

const field = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;

/** Remove acentos e caracteres fora do conjunto aceito pelos bancos. */
export const sanitize = (s: string, max: number) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(/[^A-Za-z0-9 .\-/@]/g, "")
    .toUpperCase()
    .trim()
    .slice(0, max);

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), exigido no campo 63. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (const ch of new TextEncoder().encode(payload)) {
    crc ^= ch << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface PixInput {
  key: string;
  name: string;
  city: string;
  amountCents?: number;
  /** Identificador que aparece no extrato do recebedor (até 25 letras/números). */
  txid?: string;
  message?: string;
}

export function pixPayload({ key, name, city, amountCents, txid, message }: PixInput): string {
  const account =
    field("00", "br.gov.bcb.pix") +
    field("01", key.trim()) +
    (message ? field("02", sanitize(message, 40)) : "");
  const tx = (txid ?? "***").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";

  const body =
    field("00", "01") +
    field("26", account) +
    field("52", "0000") +
    field("53", "986") +
    (amountCents && amountCents > 0 ? field("54", (amountCents / 100).toFixed(2)) : "") +
    field("58", "BR") +
    field("59", sanitize(name, 25)) +
    field("60", sanitize(city, 15)) +
    field("62", field("05", tx)) +
    "6304";
  return body + crc16(body);
}
