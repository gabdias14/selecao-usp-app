import { createHash } from "node:crypto";
import {
  matchAthlete,
  normalizeName,
  splitCsvLine,
  type AthleteRef,
  type PicPayRow,
  type Suggestion,
} from "./picpay.ts";

/**
 * Importa uma aba "Caixa AAAA" da planilha financeira do time.
 * Colunas lidas: Data, De, Para, Valor, (Saldo Conta), Obs. As demais colunas da aba
 * (tabelas de resumo ao lado) são ignoradas.
 *
 * "Conta" é o caixa do time: Para = Conta é entrada; De = Conta é saída.
 */

const MONTHS: Record<string, string> = {
  jan: "01", fev: "02", feb: "02", mar: "03", abr: "04", apr: "04", mai: "05", may: "05", jun: "06",
  jul: "07", ago: "08", aug: "08", set: "09", sep: "09", out: "10", oct: "10", nov: "11", dez: "12", dec: "12",
};

/** "10-Feb", "10-fev", "10/02", "10/02/2026" ou "2026-02-10" → "2026-02-10". */
export function parseSheetDate(raw: string, year: number): string | null {
  const t = raw.trim().toLowerCase();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return t;
  const words = /^(\d{1,2})[-/ ]([a-zç]{3})\.?$/.exec(t);
  if (words && MONTHS[words[2]!]) return `${year}-${MONTHS[words[2]!]}-${words[1]!.padStart(2, "0")}`;
  const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(t);
  if (slash) {
    const y = slash[3] ? (slash[3].length === 2 ? 2000 + Number(slash[3]) : Number(slash[3])) : year;
    return `${y}-${slash[2]!.padStart(2, "0")}-${slash[1]!.padStart(2, "0")}`;
  }
  return null;
}

/** Aceita "35", "-520.84", "1,604.10", "1.604,10", "$4,180.00" e "R$ 40,00" → centavos. */
export function parseSheetMoney(raw: string): number {
  const t = raw.replace(/[^\d.,−-]/g, "");
  const negative = /^[-−]/.test(t);
  const body = t.replace(/[-−]/g, "");
  const lastDot = body.lastIndexOf(".");
  const lastComma = body.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // O separador que aparece por último é o decimal.
    normalized = lastDot > lastComma ? body.replace(/,/g, "") : body.replace(/\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    normalized = /,\d{1,2}$/.test(body) ? body.replace(",", ".") : body.replace(/,/g, "");
  } else {
    normalized = body;
  }
  const value = Math.round(Number(normalized) * 100);
  if (!Number.isFinite(value)) throw new Error(`Valor inválido: ${raw}`);
  return negative ? -value : value;
}

const isTeamAccount = (s: string) => normalizeName(s) === "CONTA";

export function parsePlanilhaCsv(text: string, year: number): PicPayRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const header = splitCsvLine(lines.shift() ?? "").map((h) => h.toLowerCase());
  if (header[0] !== "data" || header[1] !== "de" || header[2] !== "para") {
    throw new Error('Esse arquivo não parece a aba "Caixa" da planilha (esperado: Data, De, Para, Valor).');
  }
  const seen = new Map<string, number>();
  const rows: PicPayRow[] = [];
  for (const line of lines) {
    const [rawDate = "", from = "", to = "", rawValue = "", , note = ""] = splitCsvLine(line);
    if (!rawDate || !rawValue) continue;
    const date = parseSheetDate(rawDate, year);
    if (!date) throw new Error(`Data não reconhecida: "${rawDate}"`);
    const incoming = isTeamAccount(to);
    if (!incoming && !isTeamAccount(from)) continue; // linha que não passa pelo caixa
    const counterpart = incoming ? from : to;
    const amountCents = Math.abs(parseSheetMoney(rawValue)) * (incoming ? 1 : -1);
    const base = [year, date, counterpart, amountCents].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const externalId = "planilha:" + createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 24);
    rows.push({ date, time: "", type: note || "Planilha", counterpart, amountCents, method: "", externalId });
  }
  return rows;
}

export interface SheetAthlete extends AthleteRef {
  nickname: string | null;
}

/** A planilha usa apelidos ("Dias B", "Collet"): tenta apelido, depois o nome do banco. */
export function matchSheetName(counterpart: string, athletes: SheetAthlete[]): SheetAthlete | null {
  const target = normalizeName(counterpart);
  const byNickname = athletes.filter((a) => a.nickname && normalizeName(a.nickname) === target);
  if (byNickname.length === 1) return byNickname[0]!;
  const byFirstName = athletes.filter((a) => normalizeName(a.name).split(" ")[0] === target);
  if (byFirstName.length === 1) return byFirstName[0]!;
  return (matchAthlete(counterpart, athletes) as SheetAthlete | null) ?? null;
}

export function classifySheetRow(row: PicPayRow, athletes: SheetAthlete[]): Suggestion {
  const name = normalizeName(row.counterpart);
  if (name.startsWith("SALDO")) return { action: "ignorar", reason: "Saldo de abertura da planilha" };

  if (row.amountCents > 0) {
    const athlete = matchSheetName(row.counterpart, athletes);
    return athlete
      ? { action: "importar", category: "mensalidade", userId: athlete.id, reason: `Atleta: ${athlete.name}` }
      : { action: "revisar", userId: null, reason: "Não achei atleta com esse nome ou apelido" };
  }

  const byKeyword: [RegExp, NonNullable<Suggestion["category"]>][] = [
    [/FUPE|CAMPEONATO|FEDERACAO/, "inscricao"],
    [/MATERIAL/, "material"],
    [/UBER|TRANSPORTE/, "transporte"],
  ];
  const hit = byKeyword.find(([re]) => re.test(name));
  return hit
    ? { action: "importar", category: hit[1], userId: null, reason: "Categoria pelo nome do destino" }
    : { action: "revisar", userId: null, reason: "Escolha a categoria desta saída" };
}
