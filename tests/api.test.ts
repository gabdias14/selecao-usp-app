import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "../server/db/client.ts";
import { createApp } from "../server/app.ts";

let db: Db;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ db, close } = await openDb("memory://"));
  app = createApp(db, { inviteCode: "time" });
});
afterAll(() => close());

/** Cliente mínimo que guarda o cookie de sessão de cada pessoa. */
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

describe("fluxo do time", () => {
  const tesoureiro = client();
  const atleta = client();
  const intruso = client();
  let atletaId = 0;
  let trainingId = 0;

  it("cadastro exige o código do time; o primeiro vira tesoureiro", async () => {
    expect((await intruso("POST", "/api/auth/register", { name: "X Y", email: "x@x.com", password: "123456", inviteCode: "errado" })).status).toBe(403);
    expect((await tesoureiro("POST", "/api/auth/register", { name: "Ana Tesoureira", email: "ana@x.com", password: "123456", inviteCode: "time" })).status).toBe(201);
    expect((await atleta("POST", "/api/auth/register", { name: "Bruno Atleta", email: "bruno@x.com", password: "123456", inviteCode: "time" })).status).toBe(201);
    expect((await tesoureiro("GET", "/api/me")).data.role).toBe("tesoureiro");
    const me = (await atleta("GET", "/api/me")).data;
    expect(me.role).toBe("atleta");
    atletaId = me.id;
  });

  it("sem login não vê nada", async () => {
    expect((await intruso("GET", "/api/finance/overview")).status).toBe(401);
  });

  it("atleta marca treino e só ele ou a comissão cancelam", async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const extra = await atleta("POST", "/api/trainings", { startsAt: future, location: "Raia", notes: "Físico extra" });
    expect(extra.status).toBe(201);
    const extraId = extra.data[0].id;
    const outro = client();
    await outro("POST", "/api/auth/register", { name: "Caio Outro", email: "caio@x.com", password: "123456", inviteCode: "time" });
    expect((await outro("PATCH", `/api/trainings/${extraId}`, { cancelled: true })).status).toBe(403);
    expect((await atleta("PATCH", `/api/trainings/${extraId}`, { cancelled: true })).status).toBe(200);
    expect((await tesoureiro("PATCH", `/api/trainings/${extraId}`, { cancelled: false })).status).toBe(200);
    expect((await tesoureiro("GET", `/api/trainings/${extraId}`)).data.training.creatorName).toBe("Bruno Atleta");
    await tesoureiro("PATCH", `/api/trainings/${extraId}`, { cancelled: true }); // não atrapalha os próximos testes
  });

  it("jogo aparece no filtro de próximos jogos com o adversário", async () => {
    const inTwoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const res = await atleta("POST", "/api/trainings", { kind: "jogo", title: "x Mackenzie — LigaUSP", startsAt: inTwoWeeks, location: "Mackenzie" });
    expect(res.status).toBe(201);
    const games = (await tesoureiro("GET", "/api/trainings?kind=jogo")).data;
    expect(games).toEqual([expect.objectContaining({ kind: "jogo", title: "x Mackenzie — LigaUSP" })]);
    expect((await atleta("POST", "/api/trainings", { kind: "festa", startsAt: inTwoWeeks })).status).toBe(400);
  });

  it("comissão cria treino e atleta confirma presença", async () => {
    const startsAt = new Date(Date.now() - 3600_000).toISOString(); // começou há 1h
    const created = await tesoureiro("POST", "/api/trainings", { startsAt, location: "CEPEUSP" });
    trainingId = created.data[0].id;
    expect((await atleta("PUT", `/api/trainings/${trainingId}/attendance`, { status: "vou" })).status).toBe(200);
    const list = (await tesoureiro("GET", "/api/trainings")).data;
    expect(list[0]).toMatchObject({ going: 1 });
  });

  it("pós-treino é visível para todo mundo", async () => {
    expect((await atleta("PUT", `/api/trainings/${trainingId}/checkin`, { feeling: "cansado", effort: 8, comment: "puxado" })).status).toBe(200);
    const detail = (await tesoureiro("GET", `/api/trainings/${trainingId}`)).data;
    expect(detail.checkins).toEqual([expect.objectContaining({ name: "Bruno Atleta", feeling: "cansado", effort: 8 })]);
    expect(detail.avgEffort).toBe(8);
  });

  it("mensalidade gerada automaticamente, paga e transparente", async () => {
    await tesoureiro("PUT", "/api/settings", { teamName: "Seleção USP", pixKey: "time@x.com", pixName: "Ana", pixCity: "Sao Paulo", defaultFeeCents: 3500, dueDay: 10 });
    await tesoureiro("PATCH", `/api/athletes/${atletaId}`, { monthlyFeeCents: 3500 });
    const before = (await atleta("GET", "/api/finance/me")).data;
    expect(before.items).toHaveLength(1);
    expect(before.owedCents).toBe(4000); // gerada no cadastro, com o padrão de antes
    expect(before.pix).toMatch(/^000201/);

    expect((await atleta("POST", "/api/ledger", { date: "2026-11-01", kind: "entrada", category: "mensalidade", description: "x", amountCents: 4000, userId: atletaId })).status).toBe(403);
    expect((await tesoureiro("POST", "/api/ledger", { date: "2026-11-01", kind: "entrada", category: "mensalidade", description: "Pix", amountCents: 4000, userId: atletaId })).status).toBe(201);

    const after = (await atleta("GET", "/api/finance/me")).data;
    expect(after.owedCents).toBe(0);
    expect(after.pix).toBeNull();

    const overview = (await atleta("GET", "/api/finance/overview")).data;
    const bruno = overview.athletes.find((a: { id: number }) => a.id === atletaId);
    expect(Object.values(bruno.months)).toEqual(["paga"]);
    expect(overview.balanceCents).toBe(4000);
  });

  it("coletes: atleta se escala, não escala os outros; comissão escala; sugestão gira", async () => {
    const future = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const t1 = (await tesoureiro("POST", "/api/trainings", { startsAt: future })).data[0].id;
    await atleta("PUT", `/api/trainings/${t1}/attendance`, { status: "vou" });

    // Só o Bruno vai, então a escala sugere ele.
    expect((await atleta("GET", `/api/trainings/${t1}`)).data.vests.suggestion.name).toBe("Bruno Atleta");
    // Atleta não escala outra pessoa…
    const ana = (await tesoureiro("GET", "/api/me")).data.id;
    expect((await atleta("PUT", `/api/trainings/${t1}/vests`, { userId: ana })).status).toBe(403);
    // …mas pode se oferecer.
    expect((await atleta("PUT", `/api/trainings/${t1}/vests`, { userId: atletaId })).status).toBe(200);
    const detail = (await atleta("GET", `/api/trainings/${t1}`)).data;
    expect(detail.vests.washer.name).toBe("Bruno Atleta");
    expect(detail.vests.suggestion).toBeNull();
    const list = (await atleta("GET", "/api/trainings")).data;
    expect(list.find((t: { id: number }) => t.id === t1).vestWasherName).toBe("Bruno Atleta");

    // No treino seguinte, com Ana e Bruno indo, a vez é da Ana (Bruno já lavou).
    const t2 = (await tesoureiro("POST", "/api/trainings", { startsAt: new Date(Date.now() + 4 * 86_400_000).toISOString() })).data[0].id;
    await atleta("PUT", `/api/trainings/${t2}/attendance`, { status: "vou" });
    await tesoureiro("PUT", `/api/trainings/${t2}/attendance`, { status: "vou" });
    expect((await atleta("GET", `/api/trainings/${t2}`)).data.vests.suggestion.userId).toBe(ana);
    expect((await tesoureiro("PUT", `/api/trainings/${t2}/vests`, { userId: ana })).status).toBe(200);

    const ranking = (await atleta("GET", "/api/vests/ranking")).data;
    expect(ranking.find((r: { userId: number }) => r.userId === atletaId).count).toBe(1);
  });

  it("patrimônio: cadastro, quem está com o item e histórico", async () => {
    const created = await atleta("POST", "/api/assets", {
      name: "Coletes laranja",
      category: "colete",
      quantity: 12,
      purchasedAt: "2026-03-10",
      priceCents: 18000,
    });
    expect(created.status).toBe(201);
    const id = created.data.id;

    // Qualquer um registra que pegou.
    expect((await tesoureiro("POST", `/api/assets/${id}/move`, { toUserId: atletaId, note: "lavar" })).status).toBe(200);
    const list = (await atleta("GET", "/api/assets")).data;
    expect(list[0]).toMatchObject({ name: "Coletes laranja", quantity: 12, holderName: "Bruno Atleta", status: "em_uso" });

    const detail = (await atleta("GET", `/api/assets/${id}`)).data;
    expect(detail.moves.map((m: { toName: string | null }) => m.toName)).toEqual(["Bruno Atleta", null]);

    // Quem cadastrou marca desgastado, mas só a comissão dá baixa.
    expect((await atleta("PATCH", `/api/assets/${id}`, { status: "desgastado" })).status).toBe(200);
    expect((await atleta("PATCH", `/api/assets/${id}`, { status: "baixado" })).status).toBe(403);
    expect((await tesoureiro("PATCH", `/api/assets/${id}`, { status: "baixado" })).status).toBe(200);
  });

  it("importação PicPay não duplica", async () => {
    const csv = 'data,hora,tipo,"origem / destino",valor,"forma de pagamento"\n2026-10-19,12:35,"Pix enviado","FULANO","\u2212R$ 400,00","Com saldo"';
    const preview = (await tesoureiro("POST", "/api/import/picpay/preview", { csv })).data;
    expect(preview[0].suggestion.action).toBeDefined();
    const row = { externalId: preview[0].externalId, date: "2026-10-19", kind: "saida", category: "tecnico", description: "Técnico", amountCents: 40000 };
    expect((await tesoureiro("POST", "/api/import/picpay/commit", { rows: [row] })).data.imported).toBe(1);
    expect((await tesoureiro("POST", "/api/import/picpay/commit", { rows: [row] })).data.imported).toBe(0);
    const again = (await tesoureiro("POST", "/api/import/picpay/preview", { csv })).data;
    expect(again[0].alreadyImported).toBe(true);
  });
});
