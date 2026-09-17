import type { AnyRelations } from "drizzle-orm";
import { Elysia } from "elysia";

import { autenticar, type ConfiguracaoDeAutenticacao } from "./autenticacao.ts";
import type { ContextoWeHandle } from "./contexto.ts";
import { esquemaDoEnvelope, normalizarEnvelope } from "./envelope.ts";

/**
 * Endpoint que recebe os webhooks da WeHandle: autentica, confere o envelope,
 * grava e responde 200; interpretar o payload acontece fora da resposta. A
 * retentativa deles dobra a partir de 60 minutos, então 503 (falha ao gravar) é
 * o único 5xx que vale devolver daqui.
 */

export interface OpcoesDasRotas<TRelacoes extends AnyRelations> {
  contexto: ContextoWeHandle<TRelacoes>;
  autenticacao: ConfiguracaoDeAutenticacao;

  /** Padrão: `/api/wehandle`. */
  prefixo?: string;

  /** Teto do corpo, em bytes. Padrão 8 MB, com folga para o de conformidade. */
  tamanhoMaximoDoCorpo?: number;

  /**
   * Acorda a consolidação depois de gravar um evento novo. Nunca é esperado:
   * o evento já está guardado e a varredura de retaguarda o pegaria.
   */
  aoReceber?: (eventoId: string) => void;
}

export function criarRotasWeHandle<TRelacoes extends AnyRelations>(
  opcoes: OpcoesDasRotas<TRelacoes>,
) {
  const {
    contexto,
    autenticacao,
    prefixo = "/api/wehandle",
    tamanhoMaximoDoCorpo = 8 * 1024 * 1024,
    aoReceber,
  } = opcoes;

  return (
    new Elysia({ prefix: prefixo, name: "wehandle" })
      /**
       * O corpo é lido como texto, e não pelo parser do framework, para medir o
       * tamanho antes de interpretar e guardar o cru quando o JSON vier quebrado.
       */
      .post("/webhook", async ({ request, set, server }) => {
        set.headers["cache-control"] = "no-store";

        const permissao = autenticar(request.headers, autenticacao);
        if (!permissao.ok) {
          if (permissao.motivo === "sem-segredo-configurado") {
            // 401, e não 503, para não confirmar a quem varre a internet que
            // há um endpoint mal configurado aqui.
            console.error(
              "[wehandle] WEHANDLE_WEBHOOK_SECRET não configurado: o endpoint está recusando tudo.",
            );
          }
          set.status = 401;
          return { message: "Não autorizado." };
        }

        const bruto = await request.text();

        if (bruto.length > tamanhoMaximoDoCorpo) {
          set.status = 413;
          return { message: "Corpo acima do tamanho máximo." };
        }

        let corpo: unknown;
        try {
          corpo = JSON.parse(bruto);
        } catch {
          set.status = 400;
          return { message: "Corpo não é JSON válido." };
        }

        const conferido = esquemaDoEnvelope.safeParse(corpo);
        if (!conferido.success) {
          // Sem `messageId` e `evento` não há idempotência nem como saber o
          // que é a mensagem.
          const problema = conferido.error.issues[0];
          set.status = 400;
          return {
            message: "Envelope inesperado.",
            campo: problema?.path.join(".") || undefined,
          };
        }

        const envelope = normalizarEnvelope(conferido.data);

        let resultado: { novo: boolean; id: string };
        try {
          resultado = await contexto.registrarRecebimento({
            envelope,
            corpo: corpo as Record<string, unknown>,
            ipOrigem: ipDaRequisicao(request, server),
          });
        } catch (erro) {
          // Único 5xx: o evento não foi guardado, e a retentativa de hora em
          // hora é a chance de o banco já estar de pé.
          console.error(
            "[wehandle] falha ao gravar evento:",
            envelope.messageId,
            erro instanceof Error ? erro.message : erro,
          );
          set.status = 503;
          return { message: "Não foi possível registrar o evento agora." };
        }

        if (resultado.novo && aoReceber) {
          // Sem `await`: a consolidação não pode segurar a resposta.
          try {
            aoReceber(resultado.id);
          } catch (erro) {
            console.error(
              "[wehandle] gatilho de consolidação falhou:",
              erro instanceof Error ? erro.message : erro,
            );
          }
        }

        set.status = 200;
        return {
          recebido: true,
          messageId: envelope.messageId,
          duplicado: !resultado.novo,
        };
 }, {
        detail: {
          tags: ["Webhook"],
          summary: "Recebe um evento da plataforma",
          description:
            "Autentica, confere o envelope, grava e responde 200. Evento " +
            "desconhecido e payload fora do formato são ACEITOS e guardados: " +
            "recusar custaria uma hora até a próxima retentativa. O corpo não " +
            "tem schema de validação de propósito, pelo mesmo motivo.\n\n" +
            "Respostas: 200 recebido (`duplicado: true` quando o messageId já " +
            "existe), 401 token ausente ou errado, 413 corpo acima do limite, " +
            "503 falha ao gravar (único 5xx, e a retentativa trabalha a favor).",
          security: [{ token: [] }],
        },
      })

      .get("/webhook/saude", () => ({ ok: true, modulo: "wehandle" }), {
        detail: {
          tags: ["Webhook"],
          summary: "Sonda da integração",
          description:
            "Sem autenticação e sem dado: confirma a URL configurada no painel " +
            "da WeHandle antes do primeiro evento.",
        },
      })
  );
}

type ServidorComIp = { requestIP(r: Request): { address?: string } | null };

function ipDaRequisicao(request: Request, server: unknown): string | null {
  const encaminhado = request.headers.get("x-forwarded-for");
  const primeiro = encaminhado?.split(",")[0]?.trim();
  if (primeiro) return primeiro;

  if (
    server !== null &&
    typeof server === "object" &&
    typeof (server as ServidorComIp).requestIP === "function"
  ) {
    return (server as ServidorComIp).requestIP(request)?.address ?? null;
  }
  return null;
}
