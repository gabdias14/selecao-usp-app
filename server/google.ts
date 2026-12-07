import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";

/**
 * Login com Google (OAuth 2.0 / OpenID Connect, fluxo "authorization code" feito no servidor).
 * Precisa de GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET; sem eles o botão não aparece.
 */
export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/** Endereço para onde o Google devolve a pessoa. Precisa estar cadastrado no Google Cloud. */
export function redirectUri(c: Context) {
  const base =
    process.env.APP_URL?.replace(/\/$/, "") ??
    `${c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol.replace(":", "")}://${c.req.header("host")}`;
  return `${base}/api/auth/google/callback`;
}

export function authorizeUrl(redirect: string, state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirect,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export const newState = () => randomBytes(24).toString("base64url");

/** Troca o código pelo perfil. Os testes substituem por um falso. */
export const googleDeps = {
  async exchange(code: string, redirect: string): Promise<GoogleProfile> {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    if (!res.ok) throw new Error(`Google recusou o código (${res.status}): ${await res.text()}`);
    const { id_token } = (await res.json()) as { id_token?: string };
    if (!id_token) throw new Error("Google não devolveu id_token");
    // O id_token veio direto do Google por HTTPS, em troca do nosso client_secret:
    // basta conferir os campos (OpenID Connect Core, 3.1.3.7).
    const claims = JSON.parse(Buffer.from(id_token.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
    if (claims.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("id_token de outro app");
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") throw new Error("emissor inválido");
    if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) throw new Error("id_token expirado");
    if (claims.email_verified !== true || typeof claims.email !== "string") throw new Error("e-mail do Google não verificado");
    return {
      sub: String(claims.sub),
      email: claims.email.toLowerCase(),
      name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : claims.email.split("@")[0]!,
    };
  },
};

/**
 * Quem entra com Google sem ter conta ainda precisa digitar o código do time.
 * Enquanto isso, o perfil fica num cookie assinado por 15 minutos.
 */
const key = () => process.env.GOOGLE_CLIENT_SECRET ?? "dev";
const sign = (data: string) => createHmac("sha256", key()).update(data).digest("base64url");

export function sealPending(p: GoogleProfile) {
  const data = Buffer.from(JSON.stringify({ ...p, exp: Date.now() + 15 * 60_000 })).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function openPending(token: string | undefined): GoogleProfile | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac) return null;
  const expected = Buffer.from(sign(data));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as GoogleProfile & { exp: number };
  if (p.exp < Date.now()) return null;
  return { sub: p.sub, email: p.email, name: p.name };
}
