import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { attendance, checkins, pushSubscriptions, remindersSent, trainings, users } from "../db/schema.ts";
import { hourInSaoPaulo, notifyUsers } from "../push.ts";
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
 * Rotina automática. Roda no boot do servidor e de hora em hora; é idempotente.
 * 1. cria a mensalidade do mês para cada atleta ativo;
 * 2. avisa cada estágio de cobrança por push e/ou e-mail (se RESEND_API_KEY estiver configurada);
 * 3. lembra quem foi ao treino de responder o pós-treino.
 */
export async function runDaily(db: Db, today = todayInSaoPaulo(), now = new Date()) {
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

  // Cobrança por e-mail e push só em horário decente (9h–21h em São Paulo); o job roda de hora em hora.
  let emailed = 0;
  let pushed = 0;
  const hour = hourInSaoPaulo(now);
  if (due.length && hour >= 9 && hour < 21) {
    const ids = [...new Set(due.map((d) => d.userId))];
    const [people, subs] = await Promise.all([
      db.select({ id: users.id, name: users.name, email: users.email, active: users.active }).from(users).where(inArray(users.id, ids)),
      db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)),
    ]);
    const byId = new Map(people.map((p) => [p.id, p]));
    const hasPush = new Set(subs.map((s) => s.userId));
    const hasEmail = Boolean(process.env.RESEND_API_KEY);
    for (const d of due) {
      const person = byId.get(d.userId);
      if (!person?.active || (!hasEmail && !hasPush.has(d.userId))) continue;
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
      const okEmail = hasEmail && (await sendEmail(person.email, SUBJECT[d.stage], text));
      const okPush =
        hasPush.has(d.userId) &&
        (await notifyUsers(db, [d.userId], {
          title: `💸 ${SUBJECT[d.stage]}`,
          body: `Você tem ${brl(d.owed)} em aberto. Toque para pagar com Pix.`,
          url: "/financeiro",
          tag: "mensalidade",
        })) > 0;
      if (okEmail) emailed++;
      if (okPush) pushed++;
      if (!okEmail && !okPush) {
        await db.delete(remindersSent).where(and(eq(remindersSent.chargeId, d.chargeId), eq(remindersSent.stage, d.stage)));
      }
    }
  }

  const postTraining = await postTrainingReminders(db, now);

  return { today, chargesCreated: created, remindersDue: due.length, emailed, pushed, postTraining };
}

/**
 * Duas horas depois do começo de um treino ou jogo, lembra quem confirmou presença
 * e ainda não respondeu o pós-treino. Cada evento é lembrado uma vez só.
 */
export async function postTrainingReminders(db: Db, now = new Date()) {
  const H = 3600_000;
  const events = await db
    .select({ id: trainings.id, kind: trainings.kind })
    .from(trainings)
    .where(
      and(
        eq(trainings.cancelled, false),
        isNull(trainings.postReminderSentAt),
        inArray(trainings.kind, ["treino", "jogo"]),
        lte(trainings.startsAt, new Date(now.getTime() - 2 * H)),
        gte(trainings.startsAt, new Date(now.getTime() - 12 * H)), // não ressuscita treino antigo
      ),
    );
  let sent = 0;
  for (const ev of events) {
    const [claimed] = await db
      .update(trainings)
      .set({ postReminderSentAt: now })
      .where(and(eq(trainings.id, ev.id), isNull(trainings.postReminderSentAt)))
      .returning({ id: trainings.id });
    if (!claimed) continue;
    const [going, answered] = await Promise.all([
      db.select({ userId: attendance.userId }).from(attendance).where(and(eq(attendance.trainingId, ev.id), eq(attendance.status, "vou"))),
      db.select({ userId: checkins.userId }).from(checkins).where(eq(checkins.trainingId, ev.id)),
    ]);
    const done = new Set(answered.map((a) => a.userId));
    const pending = going.map((g) => g.userId).filter((id) => !done.has(id));
    sent += await notifyUsers(db, pending, {
      title: ev.kind === "jogo" ? "🤾 Como foi o jogo?" : "🔥 Como foi o treino?",
      body: "Conta como você saiu e dá sua nota de esforço. Leva 10 segundos.",
      url: `/treinos/${ev.id}`,
      tag: `pos-${ev.id}`,
    });
  }
  return sent;
}
