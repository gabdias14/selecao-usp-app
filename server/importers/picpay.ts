import { createHash } from "node:crypto";
import type { LedgerCategory } from "../../shared/constants.ts";

/** Uma linha do CSV que o PicPay manda por e-mail ("chegou o arquivo do seu extrato"). */
export interface PicPayRow {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  type: string; // "Pix recebido", "Pix enviado", "Recarga realizada"...
  counterpart: string; // origem / destino
  amountCents: number; // positivo = entrou, negativo = saiu
  method: string;
  externalId: string;
}

export interface AthleteRef {
  id: number;
  name: string;
  bankName: string | null;
}

export interface Suggestion {
  /** importar = entra no caixa; ignorar = gasto pessoal / transferência interna; revisar = a comissão decide. */
  action: "importar" | "ignorar" | "revisar";
  category?: LedgerCategory;
  userId?: number | null;
  reason: string;
}

/** CSV simples com aspas, sem depender de biblioteca. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** "-R$ 1.150,00" (com sinal de menos unicode) → -115000 */
export function parseBrl(raw: string): number {
  const negative = /^[-\u2212]/.test(raw.trim());
  const digits = raw.replace(/[^\d,]/g, "").replace(",", ".");
  const cents = Math.round(Number(digits) * 100);
  if (!Number.isFinite(cents)) throw new Error(`Valor inválido: ${raw}`);
  return negative ? -cents : cents;
}

export function parsePicPayCsv(text: string): PicPayRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const header = splitCsvLine(lines.shift() ?? "").map((h) => h.toLowerCase());
  if (header[0] !== "data" || !header.includes("valor")) {
    throw new Error("Esse arquivo não parece o CSV de extrato do PicPay.");
  }
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const [date = "", time = "", type = "", counterpart = "", value = "", method = ""] = splitCsvLine(line);
    const amountCents = parseBrl(value);
    // Duas linhas idênticas no mesmo minuto existem (ex.: dois Pix iguais); o contador separa.
    const base = [date, time, type, counterpart, amountCents].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const externalId = "picpay:" + createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 24);
    return { date, time, type, counterpart, amountCents, method, externalId };
  });
}

export const normalizeName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .toUpperCase()
    .replace(/[^A-Z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Acha o atleta pelo nome do extrato. Primeiro pelo "nome no banco" cadastrado;
 * depois, se primeiro e último nome batem com o cadastro.
 */
export function matchAthlete(counterpart: string, athletes: AthleteRef[]): AthleteRef | null {
  const target = normalizeName(counterpart);
  const exact = athletes.find((a) => a.bankName && normalizeName(a.bankName) === target);
  if (exact) return exact;
  const parts = target.split(" ");
  const first = parts[0];
  const last = parts.at(-1);
  const loose = athletes.filter((a) => {
    const p = normalizeName(a.name).split(" ");
    return p[0] === first && p.length > 1 && p.at(-1) === last;
  });
  return loose.length === 1 ? loose[0]! : null;
}

export interface ClassifyContext {
  athletes: AthleteRef[];
  /** Nome do dono da conta PicPay (transferências para si mesmo são internas). */
  ownerName: string;
}

export function classifyTransaction(row: PicPayRow, ctx: ClassifyContext): Suggestion {
  const athlete = matchAthlete(row.counterpart, ctx.athletes);

  // TODO(human): decidir automaticamente o destino de cada linha do extrato.
  // Hoje tudo cai em "revisar" e a comissão escolhe linha por linha na tela de importação.
  return { action: "revisar", userId: athlete?.id ?? null, reason: "Sem regra ainda" };
}
