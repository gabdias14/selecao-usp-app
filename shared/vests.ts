/**
 * Escala dos coletes: quem deve levar para lavar no próximo treino.
 * Regra: entre os candidatos, quem lavou menos vezes; empate → quem lavou há
 * mais tempo (ou nunca); empate → ordem alfabética, para ser previsível.
 */

export interface WasherStat {
  userId: number;
  name: string;
  count: number;
  lastAt: string | null; // ISO da última vez que lavou
}

export function suggestWasher(candidates: { userId: number; name: string }[], stats: WasherStat[]) {
  const byUser = new Map(stats.map((s) => [s.userId, s]));
  const ranked = candidates
    .map((c) => ({ ...c, count: byUser.get(c.userId)?.count ?? 0, lastAt: byUser.get(c.userId)?.lastAt ?? null }))
    .sort(
      (a, b) =>
        a.count - b.count ||
        (a.lastAt ?? "").localeCompare(b.lastAt ?? "") ||
        a.name.localeCompare(b.name, "pt-BR"),
    );
  return ranked[0] ?? null;
}
