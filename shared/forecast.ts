/**
 * Previsão de gastos de 2027, montada a partir da planilha financeira "Seleção HM"
 * (abas Caixa 2025 e Caixa 2026). Os valores estão em centavos.
 *
 * O repositório é público: aqui só entram funções e valores, nunca nomes de pessoas.
 */
import type { LedgerCategory } from "./constants.ts";

export const FORECAST_YEAR = 2027;

export interface ForecastLine {
  label: string;
  category: LedgerCategory;
  /** Gasto previsto em cada mês de 2027 (índice 0 = janeiro). */
  months: number[];
  /** O que saiu do caixa em 2025 e em 2026, segundo a planilha. */
  actual2025Cents: number;
  actual2026Cents: number;
  /** De onde veio o número. */
  basis: string;
}

/** Monta os 12 meses a partir de um valor e da lista de meses (1 a 12) em que ele é pago. */
const monthly = (cents: number, months: number[]) =>
  Array.from({ length: 12 }, (_, i) => (months.includes(i + 1) ? cents : 0));

/** Meses com pagamento da comissão técnica: em 2025 não houve treino pago em janeiro, agosto e novembro. */
const SEASON = [2, 3, 4, 5, 6, 7, 9, 10, 11, 12];

export const FORECAST_2027: ForecastLine[] = [
  {
    label: "Técnico",
    category: "tecnico",
    months: monthly(400_00, SEASON),
    actual2025Cents: 3_600_00,
    actual2026Cents: 2_800_00,
    basis: "R$ 400 por mês, como em 2025 e 2026, nos 10 meses de temporada.",
  },
  {
    label: "Auxiliar técnico (parte do time)",
    category: "tecnico",
    months: monthly(150_00, SEASON),
    actual2025Cents: 6_250_00,
    actual2026Cents: 750_00,
    basis: "O time paga R$ 150 por mês e a LAAUSP paga o resto, como desde set/2025.",
  },
  {
    label: "Federação (FUPE)",
    category: "inscricao",
    months: monthly(360_00, [5, 6, 7]),
    actual2025Cents: 235_00,
    actual2026Cents: 1_080_00,
    basis: "Mesmo valor de 2026: R$ 1.080 entre maio e julho.",
  },
  {
    label: "Material esportivo",
    category: "material",
    months: monthly(960_00, [3]),
    actual2025Cents: 8_360_00,
    actual2026Cents: 150_00,
    basis: "Reposição de 6 bolas (R$ 960, cotação da aba cenarios 2025) no início da temporada.",
  },
  {
    label: "Campeonatos",
    category: "inscricao",
    months: monthly(0, []),
    actual2025Cents: 3_050_00,
    actual2026Cents: 0,
    basis: "Nenhum campeonato pago em 2026. Em 2025 foram R$ 3.050; ajuste se o time voltar a disputar.",
  },
];

export const sumMonths = (lines: ForecastLine[]) =>
  Array.from({ length: 12 }, (_, i) => lines.reduce((s, l) => s + l.months[i]!, 0));

export const lineTotal = (l: ForecastLine) => l.months.reduce((s, v) => s + v, 0);

/**
 * Mensalidade mínima para cobrir os gastos previstos do ano.
 *
 * @param totalCents  gasto previsto no ano
 * @param athletes    atletas ativos que deveriam pagar
 * @param adherence   fração que de fato paga (0 a 1)
 * @param balanceCents saldo atual do caixa (negativo = dívida a cobrir também)
 * @returns centavos por atleta por mês
 */
export function breakEvenFee(totalCents: number, athletes: number, adherence: number, balanceCents: number): number {
  const payers = athletes * adherence;
  if (payers <= 0) return 0;
  // Dívida entra na conta; saldo positivo abate. Cobrança nos 10 meses de temporada.
  const toCollect = Math.max(0, totalCents - balanceCents);
  const perMonth = toCollect / SEASON.length / payers;
  // Arredonda para cima em múltiplos de R$ 5, que é mais fácil de cobrar.
  return Math.ceil(perMonth / 500) * 500;
}
