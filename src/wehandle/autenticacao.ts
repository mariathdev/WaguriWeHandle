import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Autenticação dos webhooks da WeHandle: segredo compartilhado em cabeçalho,
 * configurado no painel deles. Não há HMAC do corpo, timestamp nem nonce, então
 * o endpoint só é seguro atrás de TLS e quem limita repetição é a idempotência
 * por `messageId`, não esta função.
 */

export interface ConfiguracaoDeAutenticacao {
  /** Token combinado com a WeHandle. Vazio desliga o endpoint inteiro. */
  segredo: string;

  /** Cabeçalho onde procurar o token. Padrão: `authorization`. */
  cabecalho?: string;

  /** Se o valor vem como `Bearer <token>` ou como o token puro. */
  comPrefixoBearer?: boolean;
}

export type ResultadoDaAutenticacao =
  | { ok: true }
  | { ok: false; motivo: "sem-segredo-configurado" | "ausente" | "invalido" };

/**
 * Os dois segredos passam por SHA-256 antes da comparação para os buffers terem
 * sempre o mesmo tamanho: `timingSafeEqual` lança com tamanhos diferentes, e
 * tratar essa exceção como inválido vazaria o comprimento pelo tempo.
 */
function segredosBatem(recebido: string, esperado: string): boolean {
  const a = createHash("sha256").update(recebido, "utf8").digest();
  const b = createHash("sha256").update(esperado, "utf8").digest();
  return timingSafeEqual(a, b);
}

export function autenticar(
  cabecalhos: Headers,
  config: ConfiguracaoDeAutenticacao,
): ResultadoDaAutenticacao {
  const esperado = config.segredo.trim();
  if (esperado.length === 0) return { ok: false, motivo: "sem-segredo-configurado" };

  const nome = (config.cabecalho ?? "authorization").toLowerCase();
  const bruto = cabecalhos.get(nome);
  if (!bruto) return { ok: false, motivo: "ausente" };

  const comBearer = config.comPrefixoBearer ?? true;
  let recebido = bruto.trim();

  if (comBearer) {
    // O painel da WeHandle não normaliza o prefixo, então "bearer" minúsculo
    // também vale.
    const casa = /^bearer\s+(.+)$/i.exec(recebido);
    if (!casa?.[1]) return { ok: false, motivo: "invalido" };
    recebido = casa[1].trim();
  }

  if (recebido.length === 0) return { ok: false, motivo: "invalido" };
  return segredosBatem(recebido, esperado) ? { ok: true } : { ok: false, motivo: "invalido" };
}
