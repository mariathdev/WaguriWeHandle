import { z } from "zod";

import { normalizarCnpj, normalizarCpf, normalizarId } from "./identidade.ts";

/**
 * Contrato tipado dos webhooks da WeHandle, escrito a partir dos exemplos de
 * JSON publicados; onde a lista de campos diverge do exemplo, vale o exemplo.
 * Os schemas servem para ler o que já foi recebido, nunca para recusar: a
 * retentativa da WeHandle é de hora em hora.
 */

// =============================================================================
// Peças que se repetem entre os webhooks
// =============================================================================

/**
 * Identificador que ora vem número, ora texto, para o mesmo campo, conforme o
 * webhook. Normalizado para texto, senão `12345 !== "12345"` passa em silêncio.
 */
const idFlexivel = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => normalizarId(v));

const textoOpcional = z.string().nullish().transform((v) => v?.trim() || null);

const cnpjOpcional = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined ? null : normalizarCnpj(v) || null));

const cpfOpcional = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined ? null : normalizarCpf(v) || null));

/**
 * O par `identidadeFiscal` + `tipoIdentidade` que representa empresa. O valor
 * chega com 13 dígitos quando o CNPJ perdeu o zero à esquerda; `cnpjOpcional`
 * recupera.
 */
const unidadeComIdentidade = z
  .object({
    id: idFlexivel,
    nome: textoOpcional,
    identidadeFiscal: cnpjOpcional,
    tipoIdentidade: textoOpcional,
    // O webhook de acessos usa `cnpj` no lugar de `identidadeFiscal`.
    cnpj: cnpjOpcional,
  })
  .passthrough()
  .transform((u) => ({
    id: u.id,
    nome: u.nome,
    identidadeFiscal: u.identidadeFiscal ?? u.cnpj ?? null,
    tipoIdentidade: u.tipoIdentidade ?? (u.cnpj ? "CNPJ" : null),
  }));

const pessoaComEmail = z
  .object({ id: idFlexivel, nome: textoOpcional, email: textoOpcional })
  .passthrough();

const categoria = z
  .object({ id: idFlexivel, nome: textoOpcional, status: textoOpcional })
  .passthrough();

// =============================================================================
// 1. Acessos
// =============================================================================

/**
 * Bloqueio e desbloqueio de funcionário nas catracas da unidade. A lista de
 * campos da documentação e o JSON de exemplo divergem aqui; as duas grafias de
 * nome são aceitas e o resto segue o exemplo.
 */
export const payloadAcesso = z
  .object({
    funcionario: z
      .object({
        id: idFlexivel,
        cpf: cpfOpcional,
        nome: textoOpcional,
        // Grafia usada pela lista de campos da documentação.
        nomeCompleto: textoOpcional,
      })
      .passthrough()
      .transform((f) => ({
        id: f.id,
        cpf: f.cpf,
        nome: f.nome ?? f.nomeCompleto ?? null,
      })),
    unidade: unidadeComIdentidade,
    bloqueado: z.boolean().nullish(),
    /** Texto livre longo: chega a lista inteira de pendências numa string só. */
    motivoBloqueio: z.string().max(8000).nullish(),
  })
  .passthrough();

// =============================================================================
// 2. Serviços
// =============================================================================

export const payloadServico = z
  .object({
    projeto: z
      .object({
        id: idFlexivel,
        nome: textoOpcional,
        dataInicio: textoOpcional,
        dataPrevistaTermino: textoOpcional,
        unidade: unidadeComIdentidade.nullish(),
        tipoAtividade: z
          .object({ id: idFlexivel, descricao: textoOpcional })
          .passthrough()
          .nullish(),
        gestores: z.array(pessoaComEmail).nullish(),
      })
      .passthrough(),
  })
  .passthrough();

// =============================================================================
// 3. Funcionários alocados e desalocados
// =============================================================================

export const payloadAlocacao = z
  .object({
    /** Data de alocação ou de desalocação, conforme o `eventoOrigem`. */
    data: textoOpcional,
    funcionario: z
      .object({ id: idFlexivel, cpf: cpfOpcional, nome: textoOpcional })
      .passthrough(),
    servico: z
      .object({
        id: idFlexivel,
        nome: textoOpcional,
        fornecedor: unidadeComIdentidade.nullish(),
        tomador: unidadeComIdentidade.nullish(),
      })
      .passthrough(),
  })
  .passthrough();

// =============================================================================
// 4. Fornecedores
// =============================================================================

const localidade = z
  .object({
    id: idFlexivel,
    nome: textoOpcional,
    // `bacen` no país, `ibge` no estado e na cidade.
    bacen: textoOpcional,
    ibge: textoOpcional,
  })
  .passthrough();

export const payloadFornecedor = z
  .object({
    dadosBasicos: z
      .object({
        id: idFlexivel,
        razaoSocial: textoOpcional,
        nomeFantasia: textoOpcional,
        identidadeFiscal: cnpjOpcional,
        tipoIdentidade: textoOpcional,
        /** Enum não é usado porque a lista de valores não é publicada. */
        status: textoOpcional,
        categoria: categoria.nullish(),
        criadoEm: textoOpcional,
        atualizadoEm: textoOpcional,
      })
      .passthrough(),
    endereco: z
      .object({
        pais: localidade.nullish(),
        estado: localidade.nullish(),
        cidade: localidade.nullish(),
        bairro: textoOpcional,
        logradouro: textoOpcional,
        numero: textoOpcional,
        cep: textoOpcional,
      })
      .passthrough()
      .nullish(),
    contatos: z
      .array(
        z
          .object({
            pais: localidade.nullish(),
            email: textoOpcional,
            categoria: categoria.nullish(),
            principal: z.boolean().nullish(),
          })
          .passthrough(),
      )
      .nullish(),
  })
  .passthrough();

// =============================================================================
// 5. Conformidade e aderência
// =============================================================================

const contagemDeDocumentos = z
  .object({
    risco: textoOpcional,
    aderente: z.number().nullish(),
    naoAderente: z.number().nullish(),
    conforme: z.number().nullish(),
    naoConforme: z.number().nullish(),
    total: z.number().nullish(),
  })
  .passthrough();

/**
 * Conformidade e aderência, enviado por agendamento diário às 23h. Só aqui o
 * `payload` é array, e a chave de segurança vem acentuada (`"segurança"`); as
 * duas grafias são aceitas e caem no mesmo campo.
 */
export const payloadConformidade = z.array(
  z
    .object({
      fornecedor: z
        .object({
          idFornecedor: idFlexivel,
          cnpj: cnpjOpcional,
          razaoSocial: textoOpcional,
        })
        .passthrough(),
      servicos: z
        .array(
          z
            .object({
              idServico: idFlexivel,
              servicoDestino: textoOpcional,
              tipoServico: textoOpcional,
              nomeServico: textoOpcional,
              documentos: z
                .object({
                  geral: z.array(contagemDeDocumentos).nullish(),
                  saude: z.array(contagemDeDocumentos).nullish(),
                  segurança: z.array(contagemDeDocumentos).nullish(),
                  seguranca: z.array(contagemDeDocumentos).nullish(),
                  trabalhista: z.array(contagemDeDocumentos).nullish(),
                })
                .passthrough()
                .nullish()
                .transform((d) =>
                  d
                    ? {
                        geral: d.geral ?? [],
                        saude: d.saude ?? [],
                        seguranca: d.segurança ?? d.seguranca ?? [],
                        trabalhista: d.trabalhista ?? [],
                      }
                    : null,
                ),
            })
            .passthrough(),
        )
        .nullish(),
    })
    .passthrough(),
);

// =============================================================================
// 6. Fornecedor homologado
// =============================================================================

export const payloadHomologacao = z
  .object({
    id: idFlexivel,
    descricao: textoOpcional,
    numeroRequisicao: textoOpcional,
    categoria: categoria.nullish(),
    solicitante: z
      .object({ id: idFlexivel, nome: textoOpcional })
      .passthrough()
      .nullish(),
    aprovadores: z.array(pessoaComEmail).nullish(),
    fornecedor: z
      .object({
        id: idFlexivel,
        razaoSocial: textoOpcional,
        identidadeFiscal: cnpjOpcional,
        tipoIdentidade: textoOpcional,
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

// =============================================================================
// Registro
// =============================================================================

/**
 * Os nomes de evento como a WeHandle os envia, com o sufixo de versão deles.
 * Evento fora desta lista é recebido e guardado, só não é interpretado.
 */
export const EVENTOS = {
  "funcionario:acesso:bloqueio:atualizado:v1": {
    descricao: "Bloqueio ou desbloqueio de funcionário nas catracas da unidade",
    origens: ["acessoStatusUsuarioCriado", "acessoStatusUsuarioBloqueioAtualizado"],
    schema: payloadAcesso,
  },
  "servico:atualizado:v1": {
    descricao: "Criação ou atualização de serviço (projeto)",
    origens: ["criarServico", "atualizarServico", "atualizarAtividadeServico"],
    schema: payloadServico,
  },
  "funcionario:alocado:v1": {
    descricao: "Funcionário alocado em um serviço",
    origens: ["alocacaoFuncionario"],
    schema: payloadAlocacao,
  },
  "funcionario:desalocado:v1": {
    descricao: "Funcionário desalocado de um serviço",
    origens: ["desalocacaoFuncionario"],
    schema: payloadAlocacao,
  },
  "fornecedores:atualizado:v1": {
    descricao: "Criação, atualização ou bloqueio de fornecedor",
    origens: [
      "criarFornecedor",
      "bloquearFornecedor",
      "atualizarFornecedor",
      "atualizarUnidade",
    ],
    schema: payloadFornecedor,
  },
  "conformidade-aderencia:atualizado:v1": {
    descricao: "Conformidade e aderência dos fornecedores, por agendamento diário",
    origens: [],
    schema: payloadConformidade,
  },
  "homologacao:fornecedor-homologado:v1": {
    descricao: "Fornecedor homologado",
    origens: ["fornecedorHomologado"],
    schema: payloadHomologacao,
  },
} as const;

export type NomeDeEvento = keyof typeof EVENTOS;

export function isEventoConhecido(evento: string): evento is NomeDeEvento {
  return Object.hasOwn(EVENTOS, evento);
}

export type Interpretacao =
  | { conhecido: true; valido: true; evento: NomeDeEvento; dados: unknown }
  | { conhecido: true; valido: false; evento: NomeDeEvento; problema: string }
  | { conhecido: false };

/**
 * Lê o payload conforme o tipo do evento. Nunca lança e nunca decide se a
 * mensagem é aceita: os três resultados são aceitáveis no recebimento.
 */
export function interpretar(evento: string, payload: unknown): Interpretacao {
  if (!isEventoConhecido(evento)) return { conhecido: false };

  const resultado = EVENTOS[evento].schema.safeParse(payload);
  if (resultado.success) {
    return { conhecido: true, valido: true, evento, dados: resultado.data };
  }

  const primeiro = resultado.error.issues[0];
  const onde = primeiro?.path.join(".") || "(raiz)";
  return {
    conhecido: true,
    valido: false,
    evento,
    problema: `${onde}: ${primeiro?.message ?? "formato inesperado"}`,
  };
}
