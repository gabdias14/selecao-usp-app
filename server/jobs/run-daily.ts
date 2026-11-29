// Para rodar como Cron Job do Railway, se preferir um serviço separado: `npm run job:daily`.
import { openDb } from "../db/client.ts";
import { runDaily } from "./daily.ts";

const { db, close } = await openDb();
console.log(await runDaily(db));
await close();
