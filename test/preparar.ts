import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { bancoIsolado } from "./isolado.ts";

// demo.sh já criou a base descartável. Não crie nem altere outras bases.
const db = drizzle({ connection: { connectionString: bancoIsolado() } });
try {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../migrations/", import.meta.url)) });
} finally {
  await db.$client.end();
}
