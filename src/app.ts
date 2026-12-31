import { Elysia, t } from "elysia";

import { version as VERSAO } from "../package.json";
import { openapi } from "@elysiajs/openapi";

import { env } from "./env.ts";
import {
  acordarConsolidacao,
  contextoWeHandle,
  iniciarConsolidacaoPeriodica,
} from "./consolidador.ts";
import {
  ipDoCliente,
  Limitador,
  origemProibida,
  seguranca,
} from "./seguranca.ts";
import { autenticar } from "./wehandle/autenticacao.ts";
import { criarRotasWeHandle } from "./wehandle/index.ts";
import { normalizarCnpj, normalizarCpf } from "./wehandle/identidade.ts";

export function criarApp() {
  const limitador = new Limitador(300, 60_000);
  const faxina = setInterval(() => limitador.limpar(), 60_000);
  faxina.unref?.();

  // Varredura de retaguarda: cobre o gatilho de `aoReceber` quando ele falha ou
  // o processo reinicia.
  iniciarConsolidacaoPeriodica();

  const autenticacao = { segredo: env.WEHANDLE_WEBHOOK_SECRET ?? "" };

  /** As rotas de leitura usam o mesmo token do webhook. */
  const exigirToken = ({ request, set }: { request: Request; set: { status?: number | string } }) => {
    if (!autenticar(request.headers, autenticacao).ok) {
      set.status = 401;
      return { message: "Não autorizado." };
    }
    return;
  };

  return (
    new Elysia()
      .use(seguranca)

      // A documentação sai do schema declarado em cada rota: rota sem schema
      // aparece sem parâmetro nenhum. O mesmo schema valida a entrada.
      .use(
        openapi({
          path: "/docs",
          documentation: {
            info: {
              title: "Waguri WeHandle",
              version: "1.0.0",
              description:
                "Recebe os webhooks da plataforma WeHandle, guarda o evento cru e " +
                "consolida o estado atual de funcionário, fornecedor, serviço e " +
                "alocação. Toda rota, exceto as sondas, exige o token em " +
                "`Authorization: Bearer <token>`.",
            },
            tags: [
              { name: "Webhook", description: "Entrada dos eventos da plataforma" },
              { name: "Consolidado", description: "Estado atual e histórico de alterações" },
              { name: "Sondas", description: "Vivacidade, sem token" },
            ],
            components: {
              securitySchemes: {
                token: { type: "http", scheme: "bearer", description: "Token estático combinado com a WeHandle" },
              },
            },
          },
        }),
      )

      .onRequest(({ request, server, set }) => {
        if (origemProibida(request)) {
          set.status = 403;
          return { message: "Origem não permitida.", codigo: "origem-invalida" };
        }

        const ip = ipDoCliente(request, server?.requestIP(request)?.address);
        if (!limitador.permite(ip)) {
          set.status = 429;
          set.headers["retry-after"] = "60";
          return { message: "Muitas requisições. Tente novamente em um minuto." };
        }
        return;
      })

      .onError(({ error, set, request }) => {
        if (typeof error === "object" && error !== null && "code" in error) {
          const codigo = (error as { code: unknown }).code;
          if (codigo === "NOT_FOUND") {
            set.status = 404;
            return { message: "Recurso não encontrado." };
          }
          if (codigo === "VALIDATION") {
            set.status = 422;
            return { message: "Requisição inválida." };
          }
        }

        // Detalhe só no log: a mensagem de exceção do driver traz caminho de
        // arquivo e fragmento de query.
        console.error(
          `[api] erro não tratado em ${request.method} ${new URL(request.url).pathname}:`,
          error instanceof Error ? error.stack : error,
        );
        set.status = 500;
        return { message: "Erro interno. Tente novamente." };
      })

      // Mesmo caminho que as demais APIs da casa expõem, para a equipe
      // procurar no lugar de sempre.
      .get("/version", () => ({ version: VERSAO }), {
        detail: {
          tags: ["Sondas"],
          summary: "Versão em execução",
          description: "A versão do package.json. Sem token, como as demais sondas.",
        },
      })

      .get("/health", () => ({ ok: true }), {
        detail: {
          tags: ["Sondas"],
          summary: "Vivacidade do processo",
          description:
            "Usada pelo healthcheck do container e pelo proxy. Não exige token: " +
            "fechá-la deixaria o container em loop de restart.",
        },
      })
      .get(
        "/health/db",
        async ({ set }) => {
          try {
            await contextoWeHandle.resumo();
            return { ok: true };
          } catch {
            // Healthcheck é público e a mensagem do driver expõe a string de
            // conexão.
            set.status = 503;
            return { ok: false };
          }
        },
        {
          detail: {
            tags: ["Sondas"],
            summary: "Banco responde",
            description: "503 quando o banco não responde, sem detalhe do erro.",
          },
        },
      )

      // Recebimento dos webhooks. Servidor a servidor, autenticado pelo segredo:
      // requisição sem Origin é aceita na checagem de origem.
      .use(
        criarRotasWeHandle({
          contexto: contextoWeHandle,
          autenticacao,
          aoReceber: () => acordarConsolidacao(),
        }),
      )

      // Leitura do consolidado, sob o mesmo token do webhook.
      .group("/api/wehandle", (app) =>
        app
          .onBeforeHandle(exigirToken)

          .get(
            "/funcionarios/:cpf",
            async ({ params, set }) => {
              const achado = await contextoWeHandle.funcionarioPorCpf(
                normalizarCpf(params.cpf),
              );
              if (!achado) {
                set.status = 404;
                return { message: "Funcionário não encontrado." };
              }
              return achado;
            },
            {
              params: t.Object({
                cpf: t.String({ description: "Com ou sem máscara", examples: ["00000000001"] }),
              }),
              detail: {
                tags: ["Consolidado"],
                summary: "Funcionário por CPF",
                description:
                  "Estado atual da pessoa: bloqueio, motivo e unidade, como o " +
                  "último evento de acesso deixou. 404 quando a plataforma nunca " +
                  "mandou nada sobre ela.",
                security: [{ token: [] }],
              },
            },
          )

          .get(
            "/fornecedores/:identidade",
            async ({ params, set }) => {
              const achado = await contextoWeHandle.fornecedorPorIdentidade(
                normalizarCnpj(params.identidade),
              );
              if (!achado) {
                set.status = 404;
                return { message: "Fornecedor não encontrado." };
              }
              return achado;
            },
            {
              params: t.Object({
                identidade: t.String({
                  description: "CNPJ com ou sem máscara. Treze dígitos são completados à esquerda.",
                  examples: ["01000002000100"],
                }),
              }),
              detail: {
                tags: ["Consolidado"],
                summary: "Fornecedor por identidade fiscal",
                description:
                  "Cadastro, endereço, conformidade e homologação, alimentados por " +
                  "três webhooks diferentes.",
                security: [{ token: [] }],
              },
            },
          )

          // A lista fechada vive no schema: o Elysia recusa fora dela com 422
          // antes de chegar aqui, e a mesma declaração documenta os valores.
          .get(
            "/historico/:entidade/:chave",
            async ({ params }) => {
              const { entidade } = params;
              const chave =
                entidade === "funcionario"
                  ? normalizarCpf(params.chave)
                  : entidade === "fornecedor"
                    ? normalizarCnpj(params.chave)
                    : params.chave;
              return { itens: await contextoWeHandle.historico(entidade, chave) };
            },
            {
              params: t.Object({
                entidade: t.Union(
                  [
                    t.Literal("funcionario"),
                    t.Literal("fornecedor"),
                    t.Literal("servico"),
                    t.Literal("alocacao"),
                  ],
                  { description: "Qual tabela consolidada" },
                ),
                chave: t.String({
                  description: "CPF, identidade fiscal ou id externo, conforme a entidade",
                }),
              }),
              detail: {
                tags: ["Consolidado"],
                summary: "Histórico de alterações",
                description:
                  "Uma linha por campo que mudou, do mais recente para o mais " +
                  "antigo, com o evento que causou a mudança.",
                security: [{ token: [] }],
              },
            },
          )

          .get(
            "/eventos",
            async ({ query }) => {
              const { pagina, porPagina, evento } = query;
              const { itens, total } = await contextoWeHandle.listarEventos({
                evento,
                pagina,
                porPagina,
              });
              return { itens, pagina, porPagina, total };
            },
            {
              // Faixa e padrão no schema: o Elysia converte e recusa fora dela,
              // no lugar da conversão manual que engolia entrada inválida.
              query: t.Object({
                pagina: t.Numeric({ minimum: 1, default: 1 }),
                porPagina: t.Numeric({ minimum: 1, maximum: 100, default: 20 }),
                evento: t.Optional(
                  t.String({
                    description: "Filtra por tipo",
                    examples: ["funcionario:acesso:bloqueio:atualizado:v1"],
                  }),
                ),
              }),
              detail: {
                tags: ["Consolidado"],
                summary: "Eventos recebidos",
                description: "O log cru, do mais recente para o mais antigo.",
                security: [{ token: [] }],
              },
            },
          )

          .get("/resumo", () => contextoWeHandle.resumo(), {
            detail: {
              tags: ["Consolidado"],
              summary: "Saúde da integração",
              description:
                "Quantos eventos chegaram, quantos faltam consolidar, quantos " +
                "falharam e quantos vieram em formato desconhecido.",
              security: [{ token: [] }],
            },
          }),
      )
  );
}

export type App = ReturnType<typeof criarApp>;
