import { useState } from "react";
export { brl } from "../../shared/constants.ts";

const tz = "America/Sao_Paulo";

export const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short", timeZone: tz });

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz });

/** "2026-12-10" (data sem hora) → "10/12" */
export const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Dia no calendário de São Paulo, para contar "hoje", "amanhã", "em 5 dias". */
const spDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: tz });

export function untilLabel(iso: string, now: number) {
  const days = Math.round((Date.parse(spDay(Date.parse(iso))) - Date.parse(spDay(now))) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "amanhã";
  return `em ${days} dias`;
}

export const firstName = (name: string, nickname?: string | null) => nickname || name.split(" ")[0]!;

/** Nome completo do atleta, com o apelido entre parênteses quando houver: "Gabriel Dias (Gabs)". */
export const fullName = (name: string, nickname?: string | null) => (nickname ? `${name} (${nickname})` : name);

export const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Converte "1.234,50", "35,5" ou "35.5" em centavos. */
export const toCents = (s: string) => {
  const t = s.trim();
  const n = t.includes(",") ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** Instante fixo do primeiro render (render precisa ser puro, sem Date.now() solto). */
export function useNow() {
  const [now] = useState(() => Date.now());
  return now;
}
