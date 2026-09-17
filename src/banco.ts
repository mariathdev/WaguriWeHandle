import { env } from "./env.ts";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolConfig } from "pg";

import { modelosWeHandle as schema } from "./wehandle/models.ts";

/**
 * O `pg` lê a URL inteira, mas o pool e os timeouts ficam explícitos aqui: o
 * padrão do driver é pool sem teto e espera infinita por conexão.
 */
export function configuracaoDoBanco(url: string): PoolConfig {
  let endereco: URL;
  try {
    endereco = new URL(url);
  } catch {
    throw new Error(
      "DATABASE_URL não é uma URL válida. Formato esperado: " +
        "postgresql://usuario:senha@servidor:5432/banco?sslmode=require",
    );
  }

  if (endereco.protocol !== "postgresql:" && endereco.protocol !== "postgres:") {
    throw new Error(
      `DATABASE_URL deve começar com postgresql:// (recebi "${endereco.protocol}//").`,
    );
  }

  const banco = decodeURIComponent(endereco.pathname.replace(/^\//, ""));
  if (!banco) throw new Error("DATABASE_URL não diz qual é o banco.");

  // `sslmode=require` cifra sem verificar a cadeia: serve para certificado
  // interno, e é o que dispensa a flag de confiar no servidor.
  const modo = endereco.searchParams.get("sslmode") ?? "prefer";
  const ssl =
    modo === "disable" || modo === "allow" || modo === "prefer"
      ? false
      : { rejectUnauthorized: modo === "verify-full" || modo === "verify-ca" };

  return {
    host: endereco.hostname,
    port: endereco.port ? Number(endereco.port) : 5432,
    user: decodeURIComponent(endereco.username),
    password: decodeURIComponent(endereco.password),
    database: banco,
    ssl,
    // Identifica as conexões desta API em pg_stat_activity.
    application_name: "integracao-wehandle",
    // Instância compartilhada com outros bancos: pool grande atrapalha o
    // vizinho.
    max: 10,
    min: 0,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Sem isto uma consulta travada segura a conexão do pool para sempre.
    statement_timeout: 30_000,
  };
}

// Sem `schema` no `drizzle()`: nesta versão o dialeto Postgres só o aceita
// como `relations`, e o Contexto consulta pelas tabelas importadas, não pela
// query relacional. As migrations leem o schema pelo drizzle.config.ts.
export const db = drizzle({
  connection: configuracaoDoBanco(env.DATABASE_URL),
});

export async function fecharConexoes(): Promise<void> {
  await db.$client.end();
}

export { schema };
export * from "./wehandle/models.ts";
