import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { openDb } from "./db/client.ts";
import { createApp } from "./app.ts";
import { runDaily } from "./jobs/daily.ts";

const { db } = await openDb();
const app = createApp(db);

// Em produção o mesmo processo serve o front já compilado (dist/).
if (existsSync("dist/index.html")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`Seleção USP no ar em http://localhost:${port}`));

const tick = () =>
  runDaily(db)
    .then((r) => console.log("cobrança automática", r))
    .catch((e) => console.error("cobrança automática falhou", e));
void tick();
setInterval(tick, 3600_000); // de hora em hora: cobrança (só 9h–21h) e lembrete de pós-treino
