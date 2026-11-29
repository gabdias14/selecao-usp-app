import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";

/**
 * Simula o que acontece no Railway: um banco que já tem dados na versão 0000
 * recebe as migrações novas no próximo deploy. Nada pode se perder.
 */
const full = path.resolve("drizzle");
const onlyFirst = mkdtempSync(path.join(tmpdir(), "mig-"));
afterAll(() => rmSync(onlyFirst, { recursive: true, force: true }));

describe("migrações", () => {
  it("atualizam um banco antigo sem perder dados", async () => {
    cpSync(full, onlyFirst, { recursive: true });
    const journalPath = path.join(onlyFirst, "meta/_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8"));
    journal.entries = journal.entries.slice(0, 1);
    writeFileSync(journalPath, JSON.stringify(journal));

    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: onlyFirst });
    await db.execute(sql`insert into users (name, email, password_hash) values ('Antigo', 'a@x.com', 'x')`);
    await db.execute(sql`insert into trainings (starts_at) values (now())`);

    await migrate(db, { migrationsFolder: full });

    const { rows } = await client.query<{ kind: string; vest_washer_id: number | null; users: number }>(
      "select kind, vest_washer_id, (select count(*)::int from users) as users from trainings",
    );
    expect(rows).toEqual([{ kind: "treino", vest_washer_id: null, users: 1 }]);
    const assets = await client.query("select count(*)::int as n from assets");
    expect(assets.rows).toEqual([{ n: 0 }]);
    await client.close();
  });
});
