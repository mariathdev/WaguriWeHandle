import { env } from "./env.ts";
import { Elysia } from "elysia";

/**
 * Cabeçalhos de segurança em toda resposta. A API só devolve JSON, então a CSP
 * é fechada; `/docs` é a única exceção, porque a página carrega o script que a
 * renderiza de um CDN.
 */
export const seguranca = new Elysia({ name: "seguranca" }).onRequest(
  // `onAfterHandle` de plugin nomeado não alcança as rotas da aplicação;
  // `set.headers` no `onRequest` vale também para as respostas de erro.
  ({ set, request }) => {
    set.headers["x-content-type-options"] = "nosniff";
    set.headers["x-frame-options"] = "DENY";
    set.headers["referrer-policy"] = "no-referrer";
    set.headers["cross-origin-opener-policy"] = "same-origin";
    set.headers["cross-origin-resource-policy"] = "same-site";

    // Sem a exceção a documentação renderiza em branco: `default-src 'none'`
    // bloqueia o script do CDN. A liberação é só para esta página, e só para o
    // que ela precisa de fato.
    const ehDocumentacao = new URL(request.url).pathname.startsWith("/docs");
    set.headers["content-security-policy"] = ehDocumentacao
      ? "default-src 'none'; frame-ancestors 'none'; " +
        "script-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; " +
        "font-src 'self' data:; connect-src 'self'"
      : "default-src 'none'; frame-ancestors 'none'";
    set.headers["permissions-policy"] =
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
    set.headers["cache-control"] = "no-store";

    if (env.NODE_ENV === "production") {
      set.headers["strict-transport-security"] =
        "max-age=31536000; includeSubDomains";
    }
  },
);

/**
 * X-Forwarded-For só vale com TRUST_PROXY ligado. X-Real-IP é ignorado: o proxy
 * reescreve o X-Forwarded-For, mas repassa o X-Real-IP vindo do cliente.
 */
export function ipDoCliente(
  request: Request,
  enderecoDoSocket: string | undefined,
): string {
  if (env.TRUST_PROXY) {
    // O proxy anexa à direita: o primeiro da lista é o cliente.
    const primeiro = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (primeiro) return primeiro;
  }
  return enderecoDoSocket ?? "desconhecido";
}

/**
 * Complementa o SameSite=Lax do cookie. Ausência de `Origin` é aceita: navegador
 * sempre envia em POST, cliente de linha de comando não sofre CSRF.
 */
export function origemProibida(request: Request): boolean {
  const metodo = request.method.toUpperCase();
  if (metodo === "GET" || metodo === "HEAD" || metodo === "OPTIONS") return false;

  const origem = request.headers.get("origin");
  if (!origem) return false;

  return origem !== env.CORS_ORIGIN;
}

/** Janela deslizante em memória: a API roda em uma instância só. */
export class Limitador {
  private readonly batidas = new Map<string, number[]>();

  constructor(
    private readonly maximo: number,
    private readonly janelaMs: number,
  ) {}

  permite(chave: string): boolean {
    const agora = Date.now();
    const corte = agora - this.janelaMs;
    const recentes = (this.batidas.get(chave) ?? []).filter((t) => t > corte);

    const passa = recentes.length < this.maximo;
    if (passa) recentes.push(agora);
    // Grava a lista podada mesmo ao recusar, senão a memória só cresce.
    this.batidas.set(chave, recentes);
    return passa;
  }

  limpar(): void {
    const corte = Date.now() - this.janelaMs;
    for (const [chave, marcas] of this.batidas) {
      const recentes = marcas.filter((t) => t > corte);
      if (recentes.length === 0) this.batidas.delete(chave);
      else this.batidas.set(chave, recentes);
    }
  }
}
