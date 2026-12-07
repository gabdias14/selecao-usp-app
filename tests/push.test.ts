import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openDb, type Db } from "../server/db/client.ts";
import { createApp } from "../server/app.ts";
import { pushDeps, type PushTarget } from "../server/push.ts";
import { postTrainingReminders, runDaily } from "../server/jobs/daily.ts";
import { attendance, charges, pushSubscriptions, trainings } from "../server/db/schema.ts";

let db: Db;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;

/** Cada push "enviado" cai aqui em vez de ir para o Google/Apple. */
let sent: { endpoint: string; title: string; body: string; url: string }[] = [];
let gone = new Set<string>();

beforeAll(async () => {
  ({ db, close } = await openDb("memory://"));
  app = createApp(db, { inviteCode: "time" });
  pushDeps.send = async (target: PushTarget, payload: string) => {
    if (gone.has(target.endpoint)) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: target.endpoint, ...JSON.parse(payload) });
    return { statusCode: 201, body: "", headers: {} };
  };
});
afterAll(() => close());
beforeEach(() => {
  sent = [];
  gone = new Set();
});

function client() {
  let cookie = "";
  return async (method: string, path: string, json?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    return { status: res.status, data };
  };
}

const sub = (name: string) => ({ endpoint: `https://push.example.com/${name}`, keys: { p256dh: "p", auth: "a" } });
const to = (name: string) => sent.filter((s) => s.endpoint === `https://push.example.com/${name}`);
/** As rotas mandam push sem esperar; dá um respiro para terminar. */
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("notificações push", () => {
  const ana = client(); // tesoureira
  const bruno = client();
  const caio = client();
  let brunoId = 0;
  let caioId = 0;

  it("cada um ativa no seu aparelho", async () => {
    await ana("POST", "/api/auth/register", { name: "Ana T", email: "ana@x.com", password: "123456", inviteCode: "time" });
    await bruno("POST", "/api/auth/register", { name: "Bruno A", email: "bruno@x.com", password: "123456", inviteCode: "time" });
    await caio("POST", "/api/auth/register", { name: "Caio B", email: "caio@x.com", password: "123456", inviteCode: "time" });
    brunoId = (await bruno("GET", "/api/me")).data.id;
    caioId = (await caio("GET", "/api/me")).data.id;

    const key = await bruno("GET", "/api/push/key");
    expect(key.data.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    // a chave é a mesma para todo mundo e não muda
    expect((await ana("GET", "/api/push/key")).data.publicKey).toBe(key.data.publicKey);

    for (const [c, name] of [[ana, "ana"], [bruno, "bruno"], [caio, "caio"]] as const) {
      expect((await c("POST", "/api/push/subscribe", sub(name))).status).toBe(201);
    }
    expect((await client()("POST", "/api/push/subscribe", sub("intruso"))).status).toBe(401);
    // a chave privada nunca aparece nas configurações do time
    expect(JSON.stringify((await bruno("GET", "/api/settings")).data)).not.toMatch(/private/i);
  });

  it("botão de teste chega só em quem pediu", async () => {
    expect((await bruno("POST", "/api/push/test")).data.delivered).toBe(1);
    expect(sent.map((s) => s.endpoint)).toEqual([sub("bruno").endpoint]);
  });

  let jogoId = 0;
  it("compromisso marcado avisa o time, menos quem marcou", async () => {
    const res = await bruno("POST", "/api/trainings", {
      kind: "jogo",
      title: "x Mackenzie",
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      location: "CEPEUSP",
    });
    jogoId = res.data[0].id;
    await settle();
    expect(to("bruno")).toHaveLength(0);
    expect(to("ana")).toHaveLength(1);
    expect(to("caio")[0]!.title).toContain("Jogo x Mackenzie marcado");
    expect(to("caio")[0]!.url).toBe(`/treinos/${jogoId}`);
  });

  it("escalar alguém para os coletes avisa a pessoa; se oferecer não avisa ninguém", async () => {
    await ana("PUT", `/api/trainings/${jogoId}/vests`, { userId: caioId });
    await settle();
    expect(sent).toHaveLength(1);
    expect(to("caio")[0]!.title).toContain("coletes");

    sent = [];
    await bruno("PUT", `/api/trainings/${jogoId}/vests`, { userId: brunoId });
    await settle();
    expect(sent).toHaveLength(0);
  });

  it("cancelamento avisa o time uma vez só", async () => {
    await bruno("PATCH", `/api/trainings/${jogoId}`, { cancelled: true });
    await settle();
    expect(to("ana")[0]!.title).toContain("cancelado");
    expect(to("caio")).toHaveLength(1);
    expect(to("bruno")).toHaveLength(0);

    sent = [];
    await bruno("PATCH", `/api/trainings/${jogoId}`, { cancelled: true, notes: "chuva" });
    await settle();
    expect(sent).toHaveLength(0);
  });

  it("pós-treino: lembra quem foi e não respondeu, uma vez só", async () => {
    const now = new Date();
    const [t] = await db
      .insert(trainings)
      .values({ startsAt: new Date(now.getTime() - 3 * 3600_000), location: "CEPEUSP" })
      .returning();
    await db.insert(attendance).values([
      { trainingId: t!.id, userId: brunoId, status: "vou" },
      { trainingId: t!.id, userId: caioId, status: "vou" },
    ]);
    await caio("PUT", `/api/trainings/${t!.id}/checkin`, { feeling: "otimo", effort: 7 });

    expect(await postTrainingReminders(db, now)).toBe(1);
    expect(to("bruno")[0]!.title).toContain("Como foi o treino");
    expect(to("caio")).toHaveLength(0);
    expect(to("ana")).toHaveLength(0); // não confirmou presença

    sent = [];
    expect(await postTrainingReminders(db, now)).toBe(0);
  });

  it("mensalidade: avisa por push no horário comercial, uma vez por estágio", async () => {
    const today = "2027-03-07";
    await db.insert(charges).values({ userId: brunoId, kind: "avulso", description: "Uniforme", amountCents: 9000, dueDate: "2027-03-10" });
    const madrugada = new Date("2027-03-07T06:00:00Z"); // 3h em São Paulo
    expect((await runDaily(db, today, madrugada)).pushed).toBe(0);

    const tarde = new Date("2027-03-07T17:00:00Z"); // 14h em São Paulo
    const r = await runDaily(db, today, tarde);
    expect(r.pushed).toBeGreaterThanOrEqual(1);
    expect(to("bruno").some((s) => s.title.includes("vence em 3 dias") && s.url === "/financeiro")).toBe(true);

    sent = [];
    expect((await runDaily(db, today, tarde)).pushed).toBe(0);
  });

  it("aparelho que desinstalou o app sai da lista", async () => {
    gone.add(sub("caio").endpoint);
    await bruno("POST", "/api/push/test"); // não afeta
    await caio("POST", "/api/push/test");
    const left = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, caioId));
    expect(left).toHaveLength(0);
  });

  it("desativar remove só o aparelho da própria pessoa", async () => {
    await caio("POST", "/api/push/unsubscribe", sub("bruno"));
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, brunoId))).toHaveLength(1);
    await bruno("POST", "/api/push/unsubscribe", sub("bruno"));
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, brunoId))).toHaveLength(0);
  });
});
