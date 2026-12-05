import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openDb, type Db } from "../server/db/client.ts";
import { createApp } from "../server/app.ts";
import { googleDeps, type GoogleProfile } from "../server/google.ts";
import { users } from "../server/db/schema.ts";

let db: Db;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;
/** O "Google" de mentira: cada código vale um perfil. */
const profiles: Record<string, GoogleProfile> = {};

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = "cliente-teste";
  process.env.GOOGLE_CLIENT_SECRET = "segredo-teste";
  process.env.APP_URL = "https://hm.example.com";
  ({ db, close } = await openDb("memory://"));
  app = createApp(db, { inviteCode: "time" });
  googleDeps.exchange = async (code) => {
    const p = profiles[code];
    if (!p) throw new Error("código inválido");
    return p;
  };
});
afterAll(async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.APP_URL;
  await close();
});

/** Navegador mínimo: guarda todos os cookies e não segue redirecionamentos. */
function browser() {
  const jar = new Map<string, string>();
  return async (method: string, path: string, json?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { "Content-Type": "application/json", Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    for (const set of res.headers.getSetCookie()) {
      const [pair, ...attrs] = set.split(";");
      const [k, ...v] = pair!.split("=");
      const expired = attrs.some((a) => /max-age=0/i.test(a) || /expires=thu, 01 jan 1970/i.test(a));
      if (expired) jar.delete(k!.trim());
      else jar.set(k!.trim(), v.join("="));
    }
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    return { status: res.status, location: res.headers.get("location"), data };
  };
}

/** Faz o vaivém com o Google e devolve para onde o app mandou a pessoa. */
async function googleLogin(b: ReturnType<typeof browser>, code: string) {
  const start = await b("GET", "/api/auth/google");
  expect(start.status).toBe(302);
  const url = new URL(start.location!);
  expect(url.origin).toBe("https://accounts.google.com");
  expect(url.searchParams.get("redirect_uri")).toBe("https://hm.example.com/api/auth/google/callback");
  const state = url.searchParams.get("state");
  return b("GET", `/api/auth/google/callback?code=${code}&state=${state}`);
}

describe("login com Google", () => {
  it("o botão só aparece com o Google configurado", async () => {
    expect((await browser()("GET", "/api/auth/config")).data).toEqual({ google: true });
  });

  it("primeira vez: pede o código do time e cria a conta", async () => {
    profiles.c1 = { sub: "g-ana", email: "ana@gmail.com", name: "Ana Souza Lima" };
    const b = browser();
    const back = await googleLogin(b, "c1");
    expect(back.location).toBe("/?google=cadastro");
    expect((await b("GET", "/api/me")).status).toBe(401); // ainda não entrou

    expect((await b("GET", "/api/auth/google/pending")).data).toEqual({ name: "Ana Souza Lima", email: "ana@gmail.com" });
    expect((await b("POST", "/api/auth/google/register", { name: "Ana Souza Lima", inviteCode: "errado" })).status).toBe(403);
    expect((await b("POST", "/api/auth/google/register", { name: "Ana Souza Lima", inviteCode: "time" })).status).toBe(201);
    const me = (await b("GET", "/api/me")).data;
    expect(me).toMatchObject({ name: "Ana Souza Lima", email: "ana@gmail.com", role: "tesoureiro" });
    // o cadastro pendente não pode ser reaproveitado
    expect((await b("GET", "/api/auth/google/pending")).status).toBe(404);
  });

  it("depois: entra direto", async () => {
    const b = browser();
    const back = await googleLogin(b, "c1");
    expect(back.location).toBe("/");
    expect((await b("GET", "/api/me")).data.email).toBe("ana@gmail.com");
  });

  it("quem já tinha conta com e-mail e senha entra com o Google do mesmo e-mail", async () => {
    const s = browser();
    await s("POST", "/api/auth/register", { name: "Bruno Lima", email: "bruno@gmail.com", password: "123456", inviteCode: "time" });
    profiles.c2 = { sub: "g-bruno", email: "bruno@gmail.com", name: "Bruno" };
    const b = browser();
    expect((await googleLogin(b, "c2")).location).toBe("/");
    expect((await b("GET", "/api/me")).data.name).toBe("Bruno Lima");
    const [row] = await db.select().from(users).where(eq(users.email, "bruno@gmail.com"));
    expect(row!.googleSub).toBe("g-bruno");
    // e a senha continua funcionando
    expect((await browser()("POST", "/api/auth/login", { email: "bruno@gmail.com", password: "123456" })).status).toBe(200);
  });

  it("conta criada pelo Google não entra com senha", async () => {
    expect((await browser()("POST", "/api/auth/login", { email: "ana@gmail.com", password: "google" })).status).toBe(401);
  });

  it("recusa retorno sem o state certo (proteção contra CSRF)", async () => {
    const b = browser();
    await b("GET", "/api/auth/google");
    const back = await b("GET", "/api/auth/google/callback?code=c1&state=forjado");
    expect(back.location).toBe("/?erro=google");
    expect((await b("GET", "/api/me")).status).toBe(401);
  });

  it("erro do Google volta para o login com aviso", async () => {
    expect((await googleLogin(browser(), "nao-existe")).location).toBe("/?erro=google");
  });

  it("cadastro pendente adulterado é recusado", async () => {
    const r = await app.request("/api/auth/google/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: "g_pending=eyJzdWIiOiJ4In0.assinatura-falsa" },
      body: JSON.stringify({ name: "Hacker", inviteCode: "time" }),
    });
    expect(r.status).toBe(400);
  });

  it("conta desativada não entra", async () => {
    await db.update(users).set({ active: false }).where(eq(users.email, "ana@gmail.com"));
    expect((await googleLogin(browser(), "c1")).location).toBe("/?erro=inativo");
  });
});
