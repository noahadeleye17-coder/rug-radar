import "dotenv/config";
import { closeDb, q } from "../server/db.ts";
console.table(await q(process.argv[2]));
await closeDb();
