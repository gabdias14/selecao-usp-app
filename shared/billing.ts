/**
 * Status das cobranças derivado do saldo: tudo que o atleta pagou é aplicado
 * nas cobranças da mais antiga para a mais nova (FIFO). Nada de "pago" gravado
 * na cobrança, então corrigir um lançamento nunca deixa o status inconsistente.
 */

export type ChargeStatus = "paga" | "parcial" | "informada" | "aberta" | "atrasada";

export interface ChargeLike {
  id: number;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
  informedAt?: string | Date | null;
  cancelled?: boolean;
}

export interface AllocatedCharge<T extends ChargeLike> {
  charge: T;
  coveredCents: number;
  status: ChargeStatus;
}

export interface Allocation<T extends ChargeLike> {
  items: AllocatedCharge<T>[];
  /** Pago a mais (crédito para meses futuros). */
  creditCents: number;
  /** Quanto falta pagar das cobranças já vencidas ou do mês. */
  owedCents: number;
  overdueCount: number;
}

export function allocatePayments<T extends ChargeLike>(
  charges: T[],
  paidCents: number,
  today: string,
): Allocation<T> {
  const active = charges
    .filter((c) => !c.cancelled)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);

  let remaining = paidCents;
  let owedCents = 0;
  let overdueCount = 0;

  const items = active.map((charge) => {
    const coveredCents = Math.max(0, Math.min(charge.amountCents, remaining));
    remaining -= coveredCents;
    const missing = charge.amountCents - coveredCents;

    let status: ChargeStatus;
    if (missing === 0) status = "paga";
    else if (charge.informedAt) status = "informada";
    else if (charge.dueDate < today) status = "atrasada";
    else if (coveredCents > 0) status = "parcial";
    else status = "aberta";

    if (missing > 0) owedCents += missing;
    if (status === "atrasada") overdueCount++;
    return { charge, coveredCents, status };
  });

  return { items, creditCents: Math.max(0, remaining), owedCents, overdueCount };
}

/** "2026-12" → "2026-12-10" respeitando meses curtos. */
export function dueDateFor(competence: string, dueDay: number): string {
  const [y, m] = competence.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${competence}-${String(Math.min(dueDay, last)).padStart(2, "0")}`;
}

export const competenceOf = (isoDate: string) => isoDate.slice(0, 7);

/** Data de hoje no fuso de São Paulo, em YYYY-MM-DD. */
export function todayInSaoPaulo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

export type ReminderStage = "aviso" | "vence_hoje" | "atrasada" | "atrasada_7";

/**
 * Em que momento a cobrança automática fala com o atleta.
 * Um lembrete por estágio, no máximo (o job guarda o que já mandou).
 */
export function reminderStage(dueDate: string, today: string): ReminderStage | null {
  const d = daysBetween(dueDate, today); // negativo = ainda não venceu
  if (d === -3) return "aviso";
  if (d === 0) return "vence_hoje";
  if (d >= 1 && d < 7) return d === 1 ? "atrasada" : null;
  if (d >= 7 && d % 7 === 0) return "atrasada_7";
  return null;
}
