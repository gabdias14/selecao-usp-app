import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { charges, ledger, settings, users } from "./db/schema.ts";
import { allocatePayments, competenceOf, dueDateFor, todayInSaoPaulo } from "../shared/billing.ts";

export async function getSettings(db: Db) {
  const [row] = await db.select().from(settings).where(eq(settings.id, 1));
  if (row) return row;
  const [created] = await db.insert(settings).values({ id: 1 }).onConflictDoNothing().returning();
  return created ?? (await db.select().from(settings).where(eq(settings.id, 1)))[0]!;
}

/**
 * Cria a mensalidade do mês para todo atleta ativo que ainda não tem.
 * Idempotente: o índice único (user, kind, competence) impede duplicata.
 */
export async function generateMonthlyCharges(db: Db, today = todayInSaoPaulo()) {
  const cfg = await getSettings(db);
  const competence = competenceOf(today);
  const athletes = await db
    .select({ id: users.id, fee: users.monthlyFeeCents })
    .from(users)
    .where(eq(users.active, true));

  const rows = athletes
    .map((a) => ({ userId: a.id, amountCents: a.fee ?? cfg.defaultFeeCents }))
    .filter((r) => r.amountCents > 0)
    .map((r) => ({
      ...r,
      kind: "mensalidade" as const,
      competence,
      description: `Mensalidade ${competence.slice(5)}/${competence.slice(0, 4)}`,
      dueDate: dueDateFor(competence, cfg.dueDay),
    }));
  if (rows.length === 0) return 0;
  const inserted = await db.insert(charges).values(rows).onConflictDoNothing().returning({ id: charges.id });
  return inserted.length;
}

/** Total pago por atleta (entradas de mensalidade no caixa). */
async function paidByUser(db: Db, userIds?: number[]) {
  const rows = await db
    .select({ userId: ledger.userId, total: sql<number>`coalesce(sum(${ledger.amountCents}), 0)::int` })
    .from(ledger)
    .where(
      and(
        eq(ledger.kind, "entrada"),
        eq(ledger.category, "mensalidade"),
        userIds ? inArray(ledger.userId, userIds) : sql`${ledger.userId} is not null`,
      ),
    )
    .groupBy(ledger.userId);
  return new Map(rows.map((r) => [r.userId!, Number(r.total)]));
}

export async function accountFor(db: Db, userId: number, today = todayInSaoPaulo()) {
  const list = await db.select().from(charges).where(eq(charges.userId, userId));
  const paid = (await paidByUser(db, [userId])).get(userId) ?? 0;
  return { paidCents: paid, ...allocatePayments(list, paid, today) };
}

export async function accountsForAll(db: Db, today = todayInSaoPaulo()) {
  const [all, paid] = await Promise.all([db.select().from(charges), paidByUser(db)]);
  const byUser = new Map<number, (typeof all)[number][]>();
  for (const ch of all) byUser.set(ch.userId, [...(byUser.get(ch.userId) ?? []), ch]);
  const result = new Map<number, ReturnType<typeof allocatePayments<(typeof all)[number]>> & { paidCents: number }>();
  for (const [userId, list] of byUser) {
    const p = paid.get(userId) ?? 0;
    result.set(userId, { paidCents: p, ...allocatePayments(list, p, today) });
  }
  for (const [userId, p] of paid) {
    if (!result.has(userId)) result.set(userId, { paidCents: p, ...allocatePayments([], p, today) });
  }
  return result;
}
