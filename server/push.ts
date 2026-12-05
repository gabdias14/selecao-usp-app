import webpush from "web-push";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { pushKeys, pushSubscriptions, users } from "./db/schema.ts";

export interface PushMessage {
  title: string;
  body: string;
  /** Página do app que abre ao tocar na notificação. */
  url?: string;
  /** Notificações com a mesma tag se substituem no celular em vez de empilhar. */
  tag?: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Quem de fato entrega a notificação. Os testes trocam por um falso. */
export const pushDeps = {
  send: (target: PushTarget, payload: string, keys: { publicKey: string; privateKey: string }) =>
    webpush.sendNotification(target, payload, {
      vapidDetails: { subject: vapidSubject(), publicKey: keys.publicKey, privateKey: keys.privateKey },
      TTL: 24 * 3600,
    }),
};

function vapidSubject() {
  const url = process.env.APP_URL;
  if (url?.startsWith("https://")) return url;
  return process.env.VAPID_SUBJECT ?? "mailto:selecao-usp@example.com";
}

/**
 * Chaves VAPID: usa VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY se existirem; senão gera um par
 * na primeira vez e guarda no banco. Assim não há nada para configurar no Railway.
 */
export async function getVapidKeys(db: Db) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (publicKey && privateKey) return { publicKey, privateKey };
  const [row] = await db.select().from(pushKeys).where(eq(pushKeys.id, 1));
  if (row) return row;
  const fresh = webpush.generateVAPIDKeys();
  await db.insert(pushKeys).values({ id: 1, ...fresh }).onConflictDoNothing();
  return (await db.select().from(pushKeys).where(eq(pushKeys.id, 1)))[0]!;
}

/** Manda a notificação para todos os aparelhos dessas pessoas. Devolve quantos receberam. */
export async function notifyUsers(db: Db, userIds: number[], msg: PushMessage) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  const subs = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.id, pushSubscriptions.userId))
    .where(and(inArray(pushSubscriptions.userId, ids), eq(users.active, true)));
  if (!subs.length) return 0;

  const keys = await getVapidKeys(db);
  const payload = JSON.stringify({ url: "/", ...msg });
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await pushDeps.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, keys);
        delivered++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410: o aparelho desinstalou o app ou revogou a permissão. Não adianta insistir.
        if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        else console.error("push falhou", status ?? err);
      }
    }),
  );
  return delivered;
}

/** Todo o time ativo, menos quem fez a ação. */
export async function notifyTeam(db: Db, msg: PushMessage, exceptUserId?: number) {
  const people = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.active, true), exceptUserId ? ne(users.id, exceptUserId) : undefined));
  return notifyUsers(
    db,
    people.map((p) => p.id),
    msg,
  );
}

/** Para chamar de dentro de uma rota sem atrasar a resposta nem derrubá-la se o push falhar. */
export function inBackground(p: Promise<unknown>) {
  p.catch((err) => console.error("notificação falhou", err));
}

const tz = "America/Sao_Paulo";
/** "sáb., 06/12 às 09:00" */
export function whenLabel(d: Date) {
  const day = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: tz });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  return `${day} às ${time}`;
}

/** Hora atual em São Paulo (0–23), para não mandar cobrança de madrugada. */
export const hourInSaoPaulo = (now = new Date()) =>
  Number(now.toLocaleString("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: tz }));
