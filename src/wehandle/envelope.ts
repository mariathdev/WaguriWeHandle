import { z } from "zod";

/**
 * Envelope comum aos webhooks da WeHandle.
 *
 * O webhook de conformidade escreve `evento_origem` em vez de `eventoOrigem`, e
 * manda `payload` como array enquanto os demais mandam objeto. O schema exige
 * só `messageId` e `evento`: a retentativa da WeHandle é de hora em hora, então
 * recusar por campo novo custa uma hora até a próxima chance.
 */
export const esquemaDoEnvelope = z
  .object({
    /** Chave da idempotência. */
    messageId: z.string().trim().min(1).max(200),

    /** Ex.: `fornecedores:atualizado:v1`. Diz como ler o payload. */
    evento: z.string().trim().min(1).max(200),

    /** ISO 8601. */
    dataEvento: z.string().trim().max(64).optional(),

    /** Vazio no disparo agendado. */
    eventoOrigem: z.string().trim().max(200).nullish(),
    /** Grafia usada pelo webhook de conformidade. */
    evento_origem: z.string().trim().max(200).nullish(),

    /** Ausente nos webhooks de serviço e alocação. */
    idEmpresa: z.union([z.number(), z.string()]).nullish(),

    /** Objeto em cinco webhooks, array no de conformidade. */
    payload: z.unknown(),
  })
  // Sem `.strict()`: o emissor é externo e o corpo cru fica guardado inteiro.
  .passthrough();

export type EnvelopeCru = z.infer<typeof esquemaDoEnvelope>;

export interface Envelope {
  messageId: string;
  evento: string;
  /** Nulo no disparo agendado (conformidade) ou quando o campo não veio. */
  eventoOrigem: string | null;
  idEmpresa: string | null;
  dataEvento: Date | null;
  /** O `dataEvento` como chegou, para conferência contra a origem. */
  dataEventoOriginal: string | null;
  payload: unknown;
}

/**
 * Converte `dataEvento` para `Date`, devolvendo `null` em vez de lançar.
 *
 * Data fora da faixa de 2000 a 2100 também vira `null`: ordenaria a trilha
 * errado sem sinal nenhum.
 */
export function dataDoEvento(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return null;

  const ano = data.getUTCFullYear();
  if (ano < 2000 || ano > 2100) return null;

  return data;
}

export function normalizarEnvelope(cru: EnvelopeCru): Envelope {
  // Vazio conta como ausente: no disparo agendado o campo chega como `""`.
  const origem = (cru.eventoOrigem ?? cru.evento_origem ?? "").trim();

  const empresa =
    cru.idEmpresa === null || cru.idEmpresa === undefined
      ? null
      : String(cru.idEmpresa).trim() || null;

  return {
    messageId: cru.messageId.trim(),
    evento: cru.evento.trim(),
    eventoOrigem: origem.length > 0 ? origem : null,
    idEmpresa: empresa,
    dataEvento: dataDoEvento(cru.dataEvento),
    dataEventoOriginal: cru.dataEvento ?? null,
    payload: cru.payload ?? null,
  };
}
