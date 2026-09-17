import { env } from "./src/env.ts";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/wehandle/models.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: { url: env.DATABASE_URL },
  verbose: true,
  strict: true,
});
