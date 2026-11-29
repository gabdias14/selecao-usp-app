import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema.ts";

export type Db = NodePgDatabase<typeof schema>;

const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../drizzle",
);

/**
 * Com DATABASE_URL (Railway) usa Postgres de verdade.
 * Sem ela usa PGlite: em disco (`.data/`) no dev, ou em memória com "memory://" nos testes.
 */
export async function openDb(url = process.env.DATABASE_URL): Promise<{ db: Db; close: () => Promise<void> }> {
  if (url && /^postgres(ql)?:\/\//.test(url)) {
    const pg = await import("pg");
    const pool = new pg.default.Pool({ connectionString: url, max: 5 });
    const db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    return { db, close: () => pool.end() };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  let client;
  if (url === "memory://") client = new PGlite();
  else {
    const dir = path.resolve(".data/pglite");
    mkdirSync(path.dirname(dir), { recursive: true }); // PGlite não cria as pastas-pai
    client = new PGlite(dir);
  }
  const db = drizzleLite(client, { schema });
  await migrateLite(db, { migrationsFolder });
  // As duas APIs são equivalentes para o que o app usa; unificamos o tipo.
  return { db: db as unknown as Db, close: () => client.close() };
}
