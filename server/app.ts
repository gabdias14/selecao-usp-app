import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, asc, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Context } from "hono";
import type { Db } from "./db/client.ts";
import { assetMoves, assets, attendance, charges, checkins, ledger, pushSubscriptions, settings, trainings, users } from "./db/schema.ts";
import { getVapidKeys, inBackground, notifyTeam, notifyUsers, whenLabel } from "./push.ts";
import { suggestWasher, type WasherStat } from "../shared/vests.ts";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { authorizeUrl, googleConfigured, googleDeps, newState, openPending, redirectUri, sealPending } from "./google.ts";
import { endSession, hashPassword, requireAdmin, requireUser, startSession, verifyPassword, type AppEnv } from "./auth.ts";
import { accountFor, accountsForAll, generateMonthlyCharges, getSettings } from "./billing.ts";
import { classifyTransaction, parsePicPayCsv } from "./importers/picpay.ts";
import { classifySheetRow, parsePlanilhaCsv } from "./importers/planilha.ts";
import { runDaily } from "./jobs/daily.ts";
import { ASSET_CATEGORIES, ASSET_STATUS, ATTENDANCE, EVENT_EMOJI, EVENT_KINDS, EVENT_LABEL, FEELINGS, LEDGER_CATEGORIES } from "../shared/constants.ts";
import { pixPayload } from "../shared/pix.ts";
import { todayInSaoPaulo } from "../shared/billing.ts";

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new HTTPException(400, { message: msg });
  }
  return parsed.data;
}

const idParam = (c: Context) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) throw new HTTPException(400, { message: "id inválido" });
  return id;
};

const cents = z.number().int().nonnegative();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Quantas vezes cada um ficou com os coletes (treinos não cancelados), sem contar `excludeTrainingId`. */
async function washerStats(db: Db, excludeTrainingId?: number): Promise<WasherStat[]> {
  const rows = await db
    .select({
      userId: trainings.vestWasherId,
      name: users.name,
      count: sql<number>`count(*)::int`,
      lastAt: sql<string | null>`max(${trainings.startsAt})::text`,
    })
    .from(trainings)
    .innerJoin(users, eq(users.id, trainings.vestWasherId))
    .where(
      and(
        eq(trainings.cancelled, false),
        excludeTrainingId ? sql`${trainings.id} <> ${excludeTrainingId}` : undefined,
      ),
    )
    .groupBy(trainings.vestWasherId, users.name);
  return rows.map((r) => ({ userId: r.userId!, name: r.name, count: Number(r.count), lastAt: r.lastAt }));
}

const publicUser = {
  id: users.id,
  name: users.name,
  nickname: users.nickname,
  role: users.role,
  active: users.active,
};

export function createApp(db: Db, opts: { inviteCode?: string } = {}) {
  const inviteCode = opts.inviteCode ?? process.env.INVITE_CODE ?? "selecao";
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "Erro inesperado" }, 500);
  });

  app.use("/api/*", async (c, next) => {
    c.set("db", db);
    await next();
  });

  app.get("/api/health", (c) => c.json({ ok: true }));

  // ---------- Conta ----------
  app.post("/api/auth/register", async (c) => {
    const data = await body(
      c,
      z.object({
        name: z.string().trim().min(2),
        email: z.email().transform((e) => e.toLowerCase()),
        password: z.string().min(6),
        inviteCode: z.string(),
      }),
    );
    if (data.inviteCode.trim() !== inviteCode) throw new HTTPException(403, { message: "Código do time incorreto" });
    const userId = await createUser({ name: data.name, email: data.email, passwordHash: await hashPassword(data.password) });
    await startSession(c, db, userId);
    return c.json({ ok: true }, 201);
  });

  /** Cria a conta (o primeiro cadastro vira tesoureiro) e já gera a mensalidade do mês. */
  async function createUser(values: { name: string; email: string; passwordHash: string; googleSub?: string }) {
    const [{ count }] = (await db.select({ count: sql<number>`count(*)::int` }).from(users)) as [{ count: number }];
    const [user] = await db
      .insert(users)
      .values({ ...values, role: Number(count) === 0 ? "tesoureiro" : "atleta" })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (!user) throw new HTTPException(409, { message: "Esse e-mail já tem conta" });
    await generateMonthlyCharges(db);
    return user.id;
  }

  // ---------- Login com Google ----------
  app.get("/api/auth/config", (c) => c.json({ google: googleConfigured() }));

  app.get("/api/auth/google", (c) => {
    if (!googleConfigured()) return c.redirect("/?erro=google-off");
    const state = newState();
    setCookie(c, "g_state", state, { httpOnly: true, sameSite: "Lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 600 });
    return c.redirect(authorizeUrl(redirectUri(c), state));
  });

  app.get("/api/auth/google/callback", async (c) => {
    const { code, state } = c.req.query();
    const expected = getCookie(c, "g_state");
    deleteCookie(c, "g_state", { path: "/" });
    if (!googleConfigured() || !code || !state || state !== expected) return c.redirect("/?erro=google");
    let profile;
    try {
      profile = await googleDeps.exchange(code, redirectUri(c));
    } catch (err) {
      console.error("login com Google falhou", err);
      return c.redirect("/?erro=google");
    }
    // Já tem conta: pela conta Google ou pelo mesmo e-mail (aí liga as duas).
    const [user] = await db
      .select()
      .from(users)
      .where(or(eq(users.googleSub, profile.sub), eq(users.email, profile.email)))
      .orderBy(sql`${users.googleSub} = ${profile.sub} desc nulls last`)
      .limit(1);
    if (user) {
      if (!user.active) return c.redirect("/?erro=inativo");
      if (user.googleSub !== profile.sub) await db.update(users).set({ googleSub: profile.sub }).where(eq(users.id, user.id));
      await startSession(c, db, user.id);
      return c.redirect("/");
    }
    // Primeira vez: falta o código do time.
    setCookie(c, "g_pending", sealPending(profile), {
      httpOnly: true,
      sameSite: "Lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 900,
    });
    return c.redirect("/?google=cadastro");
  });

  app.get("/api/auth/google/pending", (c) => {
    const p = openPending(getCookie(c, "g_pending"));
    if (!p) return c.json({ error: "Entre com o Google de novo" }, 404);
    return c.json({ name: p.name, email: p.email });
  });

  app.post("/api/auth/google/register", async (c) => {
    const data = await body(c, z.object({ name: z.string().trim().min(2), inviteCode: z.string() }));
    const p = openPending(getCookie(c, "g_pending"));
    if (!p) throw new HTTPException(400, { message: "O tempo acabou. Toque em Entrar com Google de novo." });
    if (data.inviteCode.trim() !== inviteCode) throw new HTTPException(403, { message: "Código do time incorreto" });
    // Senha impossível: a conta entra só pelo Google (verifyPassword recusa esse formato).
    const userId = await createUser({ name: data.name, email: p.email, passwordHash: "google", googleSub: p.sub });
    deleteCookie(c, "g_pending", { path: "/" });
    await startSession(c, db, userId);
    return c.json({ ok: true }, 201);
  });

  app.post("/api/auth/login", async (c) => {
    const data = await body(c, z.object({ email: z.string().transform((e) => e.trim().toLowerCase()), password: z.string() }));
    const [user] = await db.select().from(users).where(eq(users.email, data.email));
    if (!user || !user.active || !(await verifyPassword(data.password, user.passwordHash))) {
      throw new HTTPException(401, { message: "E-mail ou senha incorretos" });
    }
    await startSession(c, db, user.id);
    return c.json({ ok: true });
  });

  app.post("/api/auth/logout", async (c) => {
    await endSession(c, db);
    return c.json({ ok: true });
  });

  // Tudo abaixo exige login.
  app.use("/api/*", requireUser);

  app.get("/api/me", (c) => c.json(c.get("user")));

  // ---------- Notificações push ----------
  app.get("/api/push/key", async (c) => c.json({ publicKey: (await getVapidKeys(db)).publicKey }));

  app.post("/api/push/subscribe", async (c) => {
    const sub = await body(
      c,
      z.object({
        endpoint: z.url().max(2000),
        keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
      }),
    );
    const values = { userId: c.get("user").id, p256dh: sub.keys.p256dh, auth: sub.keys.auth };
    await db
      .insert(pushSubscriptions)
      .values({ endpoint: sub.endpoint, ...values })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
    return c.json({ ok: true }, 201);
  });

  app.post("/api/push/unsubscribe", async (c) => {
    const { endpoint } = await body(c, z.object({ endpoint: z.string() }));
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, c.get("user").id)));
    return c.json({ ok: true });
  });

  app.post("/api/push/test", async (c) => {
    const delivered = await notifyUsers(db, [c.get("user").id], {
      title: "Notificações ativadas ✅",
      body: "É assim que os avisos do time vão chegar no seu celular.",
      url: "/perfil",
      tag: "teste",
    });
    return c.json({ delivered });
  });

  // ---------- Treinos ----------
  app.get("/api/trainings", async (c) => {
    const past = c.req.query("scope") === "past";
    const kind = z.enum(EVENT_KINDS).optional().safeParse(c.req.query("kind")).data;
    const since = new Date(Date.now() - 3 * 3600_000); // treino de agora há pouco ainda é "próximo"
    const when = past ? lt(trainings.startsAt, since) : gte(trainings.startsAt, since);
    const list = await db
      .select({
        id: trainings.id,
        kind: trainings.kind,
        title: trainings.title,
        startsAt: trainings.startsAt,
        location: trainings.location,
        notes: trainings.notes,
        cancelled: trainings.cancelled,
        going: sql<number>`count(*) filter (where ${attendance.status} = 'vou')::int`,
        maybe: sql<number>`count(*) filter (where ${attendance.status} = 'talvez')::int`,
        notGoing: sql<number>`count(*) filter (where ${attendance.status} = 'nao_vou')::int`,
        mine: sql<string | null>`max(case when ${attendance.userId} = ${c.get("user").id} then ${attendance.status} end)`,
        vestWasherId: trainings.vestWasherId,
        vestWasherName: sql<string | null>`(select u.name from users u where u.id = ${trainings.vestWasherId})`,
      })
      .from(trainings)
      .leftJoin(attendance, eq(attendance.trainingId, trainings.id))
      .where(kind ? and(when, eq(trainings.kind, kind)) : when)
      .groupBy(trainings.id)
      .orderBy(past ? desc(trainings.startsAt) : asc(trainings.startsAt))
      .limit(past ? 30 : 20);
    return c.json(list);
  });

  // Qualquer atleta pode marcar treino (ex.: treino extra, físico em grupo).
  app.post("/api/trainings", async (c) => {
    const data = await body(
      c,
      z.object({
        kind: z.enum(EVENT_KINDS).default("treino"),
        title: z.string().trim().max(80).optional(),
        startsAt: z.iso.datetime({ offset: true }),
        location: z.string().trim().min(1).default("CEPEUSP"),
        notes: z.string().trim().optional(),
        repeatWeeks: z.number().int().min(1).max(26).default(1),
      }),
    );
    const first = new Date(data.startsAt);
    const rows = Array.from({ length: data.repeatWeeks }, (_, i) => ({
      kind: data.kind,
      title: data.title || null,
      startsAt: new Date(first.getTime() + i * 7 * 86_400_000),
      location: data.location,
      notes: data.notes || null,
      createdBy: c.get("user").id,
    }));
    const created = await db.insert(trainings).values(rows).returning({ id: trainings.id });
    const who = c.get("user");
    const what = data.kind === "jogo" && data.title ? `Jogo ${data.title}` : data.title || EVENT_LABEL[data.kind];
    const repeat = data.repeatWeeks > 1 ? ` · toda semana (${data.repeatWeeks}x)` : "";
    inBackground(
      notifyTeam(
        db,
        {
          title: `${EVENT_EMOJI[data.kind]} ${what} marcado`,
          body: `${whenLabel(first)} · ${data.location}${repeat}\nMarcado por ${who.name}. Vai?`,
          url: `/treinos/${created[0]!.id}`,
          tag: `evento-${created[0]!.id}`,
        },
        who.id,
      ),
    );
    return c.json(created, 201);
  });

  // Editar/cancelar: quem criou o treino ou a comissão.
  app.patch("/api/trainings/:id", async (c) => {
    const id = idParam(c);
    const user = c.get("user");
    const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!training) throw new HTTPException(404, { message: "Treino não encontrado" });
    if (user.role === "atleta" && training.createdBy !== user.id) {
      throw new HTTPException(403, { message: "Só quem marcou o treino ou a comissão pode alterar" });
    }
    const data = await body(
      c,
      z.object({
        cancelled: z.boolean().optional(),
        notes: z.string().nullable().optional(),
        location: z.string().optional(),
        title: z.string().trim().max(80).nullable().optional(),
      }),
    );
    await db.update(trainings).set(data).where(eq(trainings.id, id));
    if (data.cancelled && !training.cancelled) {
      const what = training.kind === "jogo" && training.title ? `Jogo ${training.title}` : training.title || EVENT_LABEL[training.kind];
      inBackground(
        notifyTeam(
          db,
          {
            title: `❌ ${what} cancelado`,
            body: `${whenLabel(training.startsAt)} · ${training.location}`,
            url: `/treinos/${id}`,
            tag: `evento-${id}`,
          },
          user.id,
        ),
      );
    }
    return c.json({ ok: true });
  });

  app.get("/api/trainings/:id", async (c) => {
    const id = idParam(c);
    const [row] = await db
      .select({ training: trainings, creatorName: users.name })
      .from(trainings)
      .leftJoin(users, eq(users.id, trainings.createdBy))
      .where(eq(trainings.id, id));
    if (!row) throw new HTTPException(404, { message: "Treino não encontrado" });
    const training = { ...row.training, creatorName: row.creatorName };
    const [presence, feelings] = await Promise.all([
      db
        .select({ userId: users.id, name: users.name, nickname: users.nickname, status: attendance.status })
        .from(attendance)
        .innerJoin(users, eq(users.id, attendance.userId))
        .where(eq(attendance.trainingId, id))
        .orderBy(asc(users.name)),
      db
        .select({
          userId: users.id,
          name: users.name,
          nickname: users.nickname,
          feeling: checkins.feeling,
          effort: checkins.effort,
          comment: checkins.comment,
        })
        .from(checkins)
        .innerJoin(users, eq(users.id, checkins.userId))
        .where(eq(checkins.trainingId, id))
        .orderBy(asc(users.name)),
    ]);
    const avgEffort = feelings.length ? feelings.reduce((s, f) => s + f.effort, 0) / feelings.length : null;

    // Coletes: quem está escalado e quem a escala sugere (entre os que vão; senão, todos os ativos).
    const stats = await washerStats(db, id);
    const going = presence.filter((p) => p.status === "vou");
    const pool = going.length
      ? going
      : await db.select({ userId: users.id, name: users.name }).from(users).where(eq(users.active, true));
    const washer = training.vestWasherId
      ? ((await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, training.vestWasherId)))[0] ?? null)
      : null;
    const suggestion = washer ? null : suggestWasher(pool, stats);

    return c.json({ training, presence, checkins: feelings, avgEffort, vests: { washer, suggestion } });
  });

  // Quem leva os coletes: o próprio atleta se oferece/desiste; comissão ou quem marcou escala qualquer um.
  app.put("/api/trainings/:id/vests", async (c) => {
    const { userId } = await body(c, z.object({ userId: z.number().int().nullable() }));
    const id = idParam(c);
    const me = c.get("user");
    const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!training) throw new HTTPException(404, { message: "Treino não encontrado" });
    const manager = me.role !== "atleta" || training.createdBy === me.id;
    const selfService = userId === me.id || (userId === null && training.vestWasherId === me.id);
    if (!manager && !selfService) {
      throw new HTTPException(403, { message: "Você pode se escalar; para escalar outra pessoa, fale com a comissão" });
    }
    await db.update(trainings).set({ vestWasherId: userId }).where(eq(trainings.id, id));
    // Avisa quem foi escalado por outra pessoa (quem se ofereceu já sabe).
    if (userId && userId !== me.id && userId !== training.vestWasherId) {
      inBackground(
        notifyUsers(db, [userId], {
          title: "🦺 Você leva os coletes",
          body: `${me.name} te escalou para lavar os coletes do ${EVENT_LABEL[training.kind].toLowerCase()} de ${whenLabel(training.startsAt)}.`,
          url: `/treinos/${id}`,
          tag: `coletes-${id}`,
        }),
      );
    }
    return c.json({ ok: true });
  });

  app.get("/api/vests/ranking", async (c) => {
    const [stats, people] = await Promise.all([
      washerStats(db),
      db.select({ userId: users.id, name: users.name, nickname: users.nickname }).from(users).where(eq(users.active, true)),
    ]);
    const byUser = new Map(stats.map((s) => [s.userId, s]));
    return c.json(
      people
        .map((p) => ({ ...p, count: byUser.get(p.userId)?.count ?? 0, lastAt: byUser.get(p.userId)?.lastAt ?? null }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR")),
    );
  });

  // ---------- Patrimônio ----------
  app.get("/api/assets", async (c) => {
    const list = await db
      .select({
        id: assets.id,
        name: assets.name,
        category: assets.category,
        quantity: assets.quantity,
        purchasedAt: assets.purchasedAt,
        priceCents: assets.priceCents,
        status: assets.status,
        notes: assets.notes,
        holderId: assets.holderId,
        holderName: users.name,
        createdBy: assets.createdBy,
        lastMoveAt: sql<string | null>`(select max(m.moved_at) from asset_moves m where m.asset_id = ${assets.id})`,
      })
      .from(assets)
      .leftJoin(users, eq(users.id, assets.holderId))
      .orderBy(asc(assets.category), asc(assets.name));
    return c.json(list);
  });

  const assetInput = z.object({
    name: z.string().trim().min(1).max(80),
    category: z.enum(ASSET_CATEGORIES),
    quantity: z.number().int().min(1).max(999).default(1),
    purchasedAt: isoDate.nullable().optional(),
    priceCents: cents.nullable().optional(),
    holderId: z.number().int().nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  });

  app.post("/api/assets", async (c) => {
    const data = await body(c, assetInput);
    const me = c.get("user");
    const [row] = await db
      .insert(assets)
      .values({ ...data, holderId: data.holderId ?? null, createdBy: me.id })
      .returning({ id: assets.id });
    await db.insert(assetMoves).values({ assetId: row!.id, toUserId: data.holderId ?? null, note: "Cadastro", movedBy: me.id });
    return c.json(row, 201);
  });

  app.get("/api/assets/:id", async (c) => {
    const id = idParam(c);
    const [asset] = await db.select().from(assets).where(eq(assets.id, id));
    if (!asset) throw new HTTPException(404, { message: "Item não encontrado" });
    const moves = await db
      .select({
        id: assetMoves.id,
        movedAt: assetMoves.movedAt,
        note: assetMoves.note,
        toName: sql<string | null>`(select u.name from users u where u.id = ${assetMoves.toUserId})`,
        byName: sql<string | null>`(select u.name from users u where u.id = ${assetMoves.movedBy})`,
      })
      .from(assetMoves)
      .where(eq(assetMoves.assetId, id))
      .orderBy(desc(assetMoves.movedAt), desc(assetMoves.id));
    return c.json({ asset, moves });
  });

  // Qualquer um registra que pegou/passou o item; o histórico mostra quem fez.
  app.post("/api/assets/:id/move", async (c) => {
    const data = await body(c, z.object({ toUserId: z.number().int().nullable(), note: z.string().trim().max(200).optional() }));
    const id = idParam(c);
    const [asset] = await db.select().from(assets).where(eq(assets.id, id));
    if (!asset) throw new HTTPException(404, { message: "Item não encontrado" });
    await db.update(assets).set({ holderId: data.toUserId }).where(eq(assets.id, id));
    await db.insert(assetMoves).values({ assetId: id, toUserId: data.toUserId, note: data.note || null, movedBy: c.get("user").id });
    return c.json({ ok: true });
  });

  // Editar dados do item: quem cadastrou ou a comissão. Dar baixa (status "baixado") só a comissão.
  app.patch("/api/assets/:id", async (c) => {
    const data = await body(c, assetInput.omit({ holderId: true }).partial().extend({ status: z.enum(ASSET_STATUS).optional() }));
    const id = idParam(c);
    const me = c.get("user");
    const [asset] = await db.select().from(assets).where(eq(assets.id, id));
    if (!asset) throw new HTTPException(404, { message: "Item não encontrado" });
    const admin = me.role !== "atleta";
    if (!admin && asset.createdBy !== me.id) throw new HTTPException(403, { message: "Só quem cadastrou ou a comissão edita" });
    if (!admin && data.status === "baixado") throw new HTTPException(403, { message: "Só a comissão dá baixa em material" });
    await db.update(assets).set(data).where(eq(assets.id, id));
    return c.json({ ok: true });
  });

  app.put("/api/trainings/:id/attendance", async (c) => {
    const { status } = await body(c, z.object({ status: z.enum(ATTENDANCE) }));
    const id = idParam(c);
    const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!training || training.cancelled) throw new HTTPException(404, { message: "Treino indisponível" });
    await db
      .insert(attendance)
      .values({ trainingId: id, userId: c.get("user").id, status })
      .onConflictDoUpdate({
        target: [attendance.trainingId, attendance.userId],
        set: { status, updatedAt: new Date() },
      });
    return c.json({ ok: true });
  });

  app.put("/api/trainings/:id/checkin", async (c) => {
    const data = await body(
      c,
      z.object({
        feeling: z.enum(FEELINGS),
        effort: z.number().int().min(0).max(10),
        comment: z.string().trim().max(500).optional(),
      }),
    );
    const id = idParam(c);
    const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!training) throw new HTTPException(404, { message: "Treino não encontrado" });
    if (training.startsAt.getTime() > Date.now()) {
      throw new HTTPException(400, { message: "O pós-treino abre quando o treino começa" });
    }
    const values = { feeling: data.feeling, effort: data.effort, comment: data.comment || null };
    await db
      .insert(checkins)
      .values({ trainingId: id, userId: c.get("user").id, ...values })
      .onConflictDoUpdate({ target: [checkins.trainingId, checkins.userId], set: values });
    return c.json({ ok: true });
  });

  // ---------- Atletas ----------
  app.get("/api/athletes", async (c) => {
    const admin = c.get("user").role !== "atleta";
    const list = await db
      .select({
        ...publicUser,
        monthlyFeeCents: users.monthlyFeeCents,
        ...(admin ? { email: users.email, phone: users.phone, bankName: users.bankName } : {}),
      })
      .from(users)
      .orderBy(asc(users.name));
    return c.json(list);
  });

  app.patch("/api/athletes/:id", requireAdmin, async (c) => {
    const data = await body(
      c,
      z.object({
        role: z.enum(["atleta", "tesoureiro", "tecnico"]).optional(),
        monthlyFeeCents: cents.nullable().optional(),
        bankName: z.string().trim().nullable().optional(),
        phone: z.string().trim().nullable().optional(),
        nickname: z.string().trim().nullable().optional(),
        active: z.boolean().optional(),
      }),
    );
    await db.update(users).set(data).where(eq(users.id, idParam(c)));
    return c.json({ ok: true });
  });

  app.patch("/api/me", async (c) => {
    const data = await body(
      c,
      z.object({
        nickname: z.string().trim().max(30).nullable().optional(),
        phone: z.string().trim().max(20).nullable().optional(),
      }),
    );
    await db.update(users).set(data).where(eq(users.id, c.get("user").id));
    return c.json({ ok: true });
  });

  // ---------- Financeiro (todos veem tudo) ----------
  app.get("/api/finance/me", async (c) => {
    const user = c.get("user");
    const [cfg, account] = await Promise.all([getSettings(db), accountFor(db, user.id)]);
    const pix =
      cfg.pixKey && account.owedCents > 0
        ? pixPayload({
            key: cfg.pixKey,
            name: cfg.pixName || cfg.teamName,
            city: cfg.pixCity,
            amountCents: account.owedCents,
            txid: `SEL${user.id}`,
            message: `Mensalidade ${user.name.split(" ")[0]}`,
          })
        : null;
    return c.json({ ...account, pix, pixKey: cfg.pixKey, today: todayInSaoPaulo() });
  });

  app.get("/api/finance/overview", async (c) => {
    const year = c.req.query("year") ?? todayInSaoPaulo().slice(0, 4);
    const [people, accounts, totals] = await Promise.all([
      db.select(publicUser).from(users).orderBy(asc(users.name)),
      accountsForAll(db),
      db
        .select({
          kind: ledger.kind,
          total: sql<number>`coalesce(sum(${ledger.amountCents}), 0)::int`,
        })
        .from(ledger)
        .groupBy(ledger.kind),
    ]);
    const income = Number(totals.find((t) => t.kind === "entrada")?.total ?? 0);
    const expense = Number(totals.find((t) => t.kind === "saida")?.total ?? 0);
    const athletes = people.map((p) => {
      const acc = accounts.get(p.id);
      const months: Record<string, string> = {};
      for (const item of acc?.items ?? []) {
        const comp = item.charge.competence;
        if (item.charge.kind === "mensalidade" && comp?.startsWith(year)) months[comp.slice(5)] = item.status;
      }
      return {
        ...p,
        months,
        paidCents: acc?.paidCents ?? 0,
        owedCents: acc?.owedCents ?? 0,
        creditCents: acc?.creditCents ?? 0,
        overdueCount: acc?.overdueCount ?? 0,
      };
    });
    return c.json({ year, athletes, balanceCents: income - expense, incomeCents: income, expenseCents: expense });
  });

  app.get("/api/athletes/:id/account", async (c) => {
    const id = idParam(c);
    const [person] = await db.select(publicUser).from(users).where(eq(users.id, id));
    if (!person) throw new HTTPException(404, { message: "Atleta não encontrado" });
    const [account, payments] = await Promise.all([
      accountFor(db, id),
      db
        .select()
        .from(ledger)
        .where(and(eq(ledger.userId, id), eq(ledger.category, "mensalidade")))
        .orderBy(desc(ledger.date)),
    ]);
    return c.json({ person, ...account, payments });
  });

  app.post("/api/charges/:id/inform", async (c) => {
    const id = idParam(c);
    const [charge] = await db.select().from(charges).where(eq(charges.id, id));
    if (!charge || charge.userId !== c.get("user").id) throw new HTTPException(404, { message: "Cobrança não encontrada" });
    await db.update(charges).set({ informedAt: new Date() }).where(eq(charges.id, id));
    return c.json({ ok: true });
  });

  app.post("/api/charges", requireAdmin, async (c) => {
    const data = await body(
      c,
      z.object({
        userIds: z.array(z.number().int()).min(1),
        description: z.string().trim().min(2),
        amountCents: cents.min(1),
        dueDate: isoDate,
      }),
    );
    await db.insert(charges).values(
      data.userIds.map((userId) => ({
        userId,
        kind: "avulso" as const,
        competence: null,
        description: data.description,
        amountCents: data.amountCents,
        dueDate: data.dueDate,
      })),
    );
    return c.json({ ok: true }, 201);
  });

  app.patch("/api/charges/:id", requireAdmin, async (c) => {
    const data = await body(c, z.object({ cancelled: z.boolean().optional(), amountCents: cents.optional() }));
    await db.update(charges).set(data).where(eq(charges.id, idParam(c)));
    return c.json({ ok: true });
  });

  // ---------- Caixa ----------
  app.get("/api/ledger", async (c) => {
    const list = await db
      .select({
        id: ledger.id,
        date: ledger.date,
        kind: ledger.kind,
        category: ledger.category,
        description: ledger.description,
        amountCents: ledger.amountCents,
        source: ledger.source,
        userId: ledger.userId,
        userName: users.name,
      })
      .from(ledger)
      .leftJoin(users, eq(users.id, ledger.userId))
      .orderBy(desc(ledger.date), desc(ledger.id))
      .limit(500);
    return c.json(list);
  });

  const ledgerInput = z.object({
    date: isoDate,
    kind: z.enum(["entrada", "saida"]),
    category: z.enum(LEDGER_CATEGORIES),
    description: z.string().trim().min(1),
    amountCents: cents.min(1),
    userId: z.number().int().nullable().optional(),
  });

  app.post("/api/ledger", requireAdmin, async (c) => {
    const data = await body(c, ledgerInput);
    if (data.category === "mensalidade" && (!data.userId || data.kind !== "entrada")) {
      throw new HTTPException(400, { message: "Mensalidade precisa ser uma entrada ligada a um atleta" });
    }
    const [row] = await db
      .insert(ledger)
      .values({ ...data, userId: data.userId ?? null, createdBy: c.get("user").id })
      .returning({ id: ledger.id });
    return c.json(row, 201);
  });

  app.delete("/api/ledger/:id", requireAdmin, async (c) => {
    await db.delete(ledger).where(eq(ledger.id, idParam(c)));
    return c.json({ ok: true });
  });

  // ---------- Importar extrato PicPay ----------
  app.post("/api/import/picpay/preview", requireAdmin, async (c) => {
    const { csv } = await body(c, z.object({ csv: z.string().min(10) }));
    let rows;
    try {
      rows = parsePicPayCsv(csv);
    } catch (e) {
      throw new HTTPException(400, { message: (e as Error).message });
    }
    const [athletes, existing, me] = await Promise.all([
      db.select({ id: users.id, name: users.name, bankName: users.bankName }).from(users),
      db.select({ externalId: ledger.externalId }).from(ledger).where(eq(ledger.source, "picpay")),
      db.select({ name: users.name }).from(users).where(eq(users.id, c.get("user").id)),
    ]);
    const known = new Set(existing.map((e) => e.externalId));
    const ctx = { athletes, ownerName: me[0]?.name ?? "" };
    return c.json(
      rows.map((row) => ({
        ...row,
        alreadyImported: known.has(row.externalId),
        suggestion: classifyTransaction(row, ctx),
      })),
    );
  });

  // ---------- Importar aba "Caixa" da planilha financeira ----------
  app.post("/api/import/planilha/preview", requireAdmin, async (c) => {
    const { csv, year } = await body(c, z.object({ csv: z.string().min(10), year: z.number().int().min(2020).max(2100) }));
    let rows;
    try {
      rows = parsePlanilhaCsv(csv, year);
    } catch (e) {
      throw new HTTPException(400, { message: (e as Error).message });
    }
    const [athletes, existing] = await Promise.all([
      db.select({ id: users.id, name: users.name, nickname: users.nickname, bankName: users.bankName }).from(users),
      db.select({ externalId: ledger.externalId }).from(ledger).where(eq(ledger.source, "planilha")),
    ]);
    const known = new Set(existing.map((e) => e.externalId));
    return c.json(
      rows.map((row) => ({
        ...row,
        alreadyImported: known.has(row.externalId),
        suggestion: classifySheetRow(row, athletes),
      })),
    );
  });

  for (const source of ["picpay", "planilha"] as const) {
    app.post(`/api/import/${source}/commit`, requireAdmin, async (c) => {
      const { rows } = await body(
        c,
        z.object({ rows: z.array(ledgerInput.extend({ externalId: z.string().startsWith(`${source}:`) })) }),
      );
      if (rows.length === 0) return c.json({ imported: 0 });
      const inserted = await db
        .insert(ledger)
        .values(rows.map((r) => ({ ...r, userId: r.userId ?? null, source, createdBy: c.get("user").id })))
        .onConflictDoNothing()
        .returning({ id: ledger.id });
      return c.json({ imported: inserted.length });
    });
  }

  // ---------- Configurações ----------
  app.get("/api/settings", async (c) => c.json(await getSettings(db)));

  app.put("/api/settings", requireAdmin, async (c) => {
    const data = await body(
      c,
      z.object({
        teamName: z.string().trim().min(1),
        pixKey: z.string().trim(),
        pixName: z.string().trim(),
        pixCity: z.string().trim().min(1),
        defaultFeeCents: cents,
        dueDay: z.number().int().min(1).max(28),
      }),
    );
    await getSettings(db);
    await db.update(settings).set(data).where(eq(settings.id, 1));
    return c.json({ ok: true });
  });

  app.post("/api/jobs/daily", requireAdmin, async (c) => c.json(await runDaily(db)));

  return app;
}
