import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { db, fecharConexoes } from "./banco.ts";

const aquiDir = path.dirname(fileURLToPath(import.meta.url));

console.log("[db] aplicando migrations…");
await migrate(db, { migrationsFolder: path.resolve(aquiDir, "../migrations") });
console.log("[db] migrations aplicadas.");

await fecharConexoes();
