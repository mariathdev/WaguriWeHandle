import { z } from "zod";

const booleanoDeTexto = z
  .enum(["true", "false"])
  .default("false")
  .transform((valor) => valor === "true");

const esquema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),

  /** Formato, pool e modo de SSL: quem valida é o `configuracaoDoBanco`. */
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => /^postgres(ql)?:\/\//.test(v), {
      message: "DATABASE_URL deve começar com postgresql://.",
    }),

  SERVER_HOST: z.string().default("127.0.0.1"),
  SERVER_PORT: z.coerce.number().int().positive().default(9200),

  /**
   * Única origem de navegador aceita. A API é consumida servidor a servidor
   * (que não manda `Origin`), então isto só existe como defesa de CSRF caso um
   * cliente de navegador venha a existir. Nunca use "*".
   */
  CORS_ORIGIN: z.url(),

  /**
   * Token do webhook, configurado no painel da WeHandle como
   * `Authorization: Bearer <token>`, e também exigido nas rotas de leitura.
   *
   * Mínimo 48 e sem espaço: é a única prova de identidade (não há assinatura do
   * corpo nem janela de validade) e é estático, porque trocar exige que a
   * WeHandle reconfigure o painel. Um segredo assim compra tamanho em vez de
   * rotação. Sem ele, a API recusa tudo com 401.
   */
  WEHANDLE_WEBHOOK_SECRET: z
    .string()
    .min(48, "WEHANDLE_WEBHOOK_SECRET: use ao menos 48 caracteres aleatórios.")
    .refine((v) => !/\s/.test(v), {
      message: "WEHANDLE_WEBHOOK_SECRET não pode conter espaço: vai num cabeçalho HTTP.",
    })
    .optional(),

  /**
   * Só ligue atrás de um proxy que SOBRESCREVE X-Forwarded-For. Sem proxy, o
   * cliente escolhe o próprio IP e o rate-limit deixa de existir.
   */
  TRUST_PROXY: booleanoDeTexto,
});

export type Env = z.infer<typeof esquema>;

function carregar(): Env {
  // Variável vazia conta como ausente: cai no optional em vez de falhar no
  // min(1).
  const bruto: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(process.env)) {
    if (valor !== undefined && valor !== "") bruto[chave] = valor;
  }

  const resultado = esquema.safeParse(bruto);
  if (!resultado.success) {
    const problemas = resultado.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Ambiente inválido:\n${problemas}`);
  }

  const env = resultado.data;

  if (env.NODE_ENV === "production" && !env.WEHANDLE_WEBHOOK_SECRET) {
    throw new Error(
      "Ambiente inseguro para produção:\n" +
        "  - WEHANDLE_WEBHOOK_SECRET ausente: a API recusaria todos os webhooks.",
    );
  }

  return env;
}

export const env: Env = carregar();
