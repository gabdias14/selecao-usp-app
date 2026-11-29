import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { remindersSent, users } from "../db/schema.ts";
import { accountsForAll, generateMonthlyCharges, getSettings } from "../billing.ts";
import { reminderStage, todayInSaoPaulo, type ReminderStage } from "../../shared/billing.ts";
import { brl } from "../../shared/constants.ts";

const SUBJECT: Record<ReminderStage, string> = {
  aviso: "Sua mensalidade vence em 3 dias",
  vence_hoje: "Sua mensalidade vence hoje",
  atrasada: "Mensalidade em atraso",
  atrasada_7: "Lembrete: mensalidade em atraso",
};

async function sendEmail(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text }),
  });
  if (!res.ok) console.error("Resend falhou", res.status, await res.text());
  return res.ok;
}

/**
 * Cobrança automática. Roda no boot do servidor e a cada 6 horas; é idempotente.
 * 1. cria a mensalidade do mês para cada atleta ativo;
 * 2. manda um e-mail por estágio de cobrança (se RESEND_API_KEY estiver configurada).
 */
export async function runDaily(db: Db, today = todayInSaoPaulo()) {
  const created = await generateMonthlyCharges(db, today);
  const cfg = await getSettings(db);
  const accounts = await accountsForAll(db, today);

  const due: { chargeId: number; userId: number; stage: ReminderStage; owed: number }[] = [];
  for (const [userId, acc] of accounts) {
    for (const item of acc.items) {
      if (item.status === "paga" || item.status === "informada") continue;
      const stage = reminderStage(item.charge.dueDate, today);
      if (stage) due.push({ chargeId: item.charge.id, userId, stage, owed: acc.owedCents });
    }
  }

  let emailed = 0;
  if (due.length && process.env.RESEND_API_KEY) {
    const people = await db
      .select({ id: users.id, name: users.name, email: users.email, active: users.active })
      .from(users)
      .where(inArray(users.id, [...new Set(due.map((d) => d.userId))]));
    const byId = new Map(people.map((p) => [p.id, p]));
    for (const d of due) {
      const person = byId.get(d.userId);
      if (!person?.active) continue;
      const [fresh] = await db
        .insert(remindersSent)
        .values({ chargeId: d.chargeId, stage: d.stage })
        .onConflictDoNothing()
        .returning();
      if (!fresh) continue; // já avisado neste estágio
      const text =
        `Oi, ${person.name.split(" ")[0]}!\n\n` +
        `Você tem ${brl(d.owed)} em aberto com a ${cfg.teamName}.\n` +
        `Abra o app para pagar com Pix: ${process.env.APP_URL ?? ""}\n\n` +
        `Se já pagou, toque em "Já paguei" no app e a tesouraria confirma.`;
      if (await sendEmail(person.email, SUBJECT[d.stage], text)) emailed++;
      else await db.delete(remindersSent).where(eq(remindersSent.chargeId, d.chargeId));
    }
  }

  return { today, chargesCreated: created, remindersDue: due.length, emailed };
}
