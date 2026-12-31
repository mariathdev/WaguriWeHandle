import { bancoIsolado } from "./isolado.ts";

process.env.DATABASE_URL = bancoIsolado();
process.env.NODE_ENV = "test";
process.env.WEHANDLE_WEBHOOK_SECRET = crypto.randomUUID() + crypto.randomUUID();
