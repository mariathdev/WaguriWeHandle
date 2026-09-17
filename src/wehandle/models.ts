import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTableCreator,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Fábrica de tabelas do módulo. Nomes de coluna são explícitos (prefixo da
 * tabela whe_/whf_/whr_/whs_/wha_/wht_ mais o marcador de tipo), então não há
 * conversão de caixa a fazer aqui.
 */
const tabela = pgTableCreator((nome) => nome);

/**
 * Tamanhos das colunas de texto. O teto declarado documenta o formato do dado
 * e mantém previsível o tamanho das chaves de índice.
 */
const T = {
  /** Id interno (uuid com hífens: 36). */
  id: 64,
  /**
   * CPF, só dígitos. Mesmo teto de `user.cpf`: a chave é o documento, e um
   * valor maior que isso não é CPF.
   */
  cpf: 11,
  /**
   * CNPJ (14) com folga: `normalizarCnpj` devolve o valor cru quando vem com
   * mais dígitos, e truncar a chave de um fornecedor o transformaria noutro.
   */
  identidadeFiscal: 20,
  /** Id externo da WeHandle, sem formato publicado. */
  chave: 64,
  messageId: 120,
  /** Nome de evento, ex.: `fornecedores:atualizado:v1`. */
  evento: 120,
  nome: 255,
  /** Valor de lista fechada cujo conjunto a WeHandle não publica. */
  enumerado: 40,
  texto: 255,
  erro: 1000,
  /** IPv6 completo cabe em 45. */
  ip: 45,
  campo: 120,
} as const;

/** `now()` é `timestamptz`: guarda o instante absoluto, não a hora local. */
const agora = sql`now()`;

/**
 * As tabelas ficam dentro do módulo, e o `src/banco` apenas reexporta daqui
 * para as migrations enxergarem. O acesso passa pelo `ContextoWeHandle`.
 *
 * O dado existe em dois níveis: `wehandle_evento` é o log cru e imutável, uma
 * linha por entrega; as tabelas consolidadas guardam o estado atual, uma linha
 * por entidade. O log é a fonte da verdade e o consolidado é a projeção dele,
 * por isso o caminho é receber, gravar no log, responder 200 e consolidar
 * depois: uma falha de interpretação durante o recebimento viraria HTTP 500 e
 * a próxima entrega só viria na retentativa da WeHandle, de hora em hora (base
 * 60min x 2^tentativa). Cada diferença encontrada ao consolidar vira uma linha
 * em `wehandle_alteracao`.
 */

// =============================================================================
// Nível 1: o log do que chegou
// =============================================================================

/**
 * Cada mensagem recebida da WeHandle, guardada crua.
 *
 * O corpo inteiro é gravado antes de qualquer interpretação e é a fonte da
 * verdade; os campos ao lado são cópias extraídas do envelope para permitir
 * consulta sem abrir o JSON.
 */
export const wehandleEvento = tabela(
  "wehandle_evento",
  {
    /** Id interno; o identificador da WeHandle é o `messageId`. */
    id: varchar("whe_cd_codigo", { length: T.id }).primaryKey(),

    /**
     * Identificador da mensagem na WeHandle e chave da idempotência: o índice
     * único abaixo é o que faz a retentativa deles colidir em vez de gerar um
     * registro e uma consolidação por tentativa.
     */
    messageId: varchar("whe_cd_mensagem", { length: T.messageId }).notNull(),

    /** Ex.: `fornecedores:atualizado:v1`. */
    evento: varchar("whe_ds_evento", { length: T.evento }).notNull(),

    /** O evento interno que originou. Nulo no disparo agendado (conformidade). */
    eventoOrigem: varchar("whe_ds_evento_origem", { length: T.evento }),

    /** Texto, não inteiro: chega como número num webhook e como texto noutro. */
    idEmpresa: varchar("whe_cd_empresa", { length: T.chave }),

    /** Instante informado pela WeHandle. Nulo se não veio ou não era data. */
    dataEvento: timestamp("whe_dt_evento", { withTimezone: true, precision: 3 }),

    /** Instante de entrada. Nunca nulo, e é por ele que se ordena. */
    recebidoEm: timestamp("whe_dt_recebido", { withTimezone: true, precision: 3 }).notNull().default(agora),

    /** O tipo de evento está no registro do módulo. */
    conhecido: boolean("whe_fg_conhecido").notNull().default(false),

    /** O payload bateu com o formato esperado para o tipo. */
    payloadValido: boolean("whe_fg_payload_valido").notNull().default(false),

    problemaDeFormato: varchar("whe_ds_problema_formato", { length: T.erro }),

    /**
     * O envelope inteiro, como chegou. Nunca guardar aqui cabeçalho de
     * autenticação: o token da WeHandle é segredo da aplicação e esta tabela é
     * lida por mais gente do que um cofre de segredos.
     */
    corpo: jsonb("whe_ds_corpo").$type<Record<string, unknown>>().notNull(),

    /** Nulo enquanto ninguém consolidou. É o que define a fila de trabalho. */
    processadoEm: timestamp("whe_dt_processado", { withTimezone: true, precision: 3 }),
    erroProcessamento: varchar("whe_ds_erro_processamento", { length: T.erro }),
    tentativasDeProcessamento: integer("whe_nr_tentativas").notNull().default(0),

    ipOrigem: varchar("whe_ds_ip_origem", { length: T.ip }),
  },
  (t) => [
    // A idempotência depende deste índice.
    uniqueIndex("idx_wehandle_evento_mensagem_unique").on(t.messageId),
    index("idx_wehandle_evento_evento").on(t.evento),
    index("idx_wehandle_evento_recebido").on(t.recebidoEm),
    // Parcial: a fila varre só o pendente, e o índice não cresce junto com o
    // histórico.
    index("idx_wehandle_evento_pendentes")
      .on(t.recebidoEm)
      .where(sql`${t.processadoEm} is null`),
  ],
);

// =============================================================================
// Nível 2: o estado atual
//
// Uma linha por entidade. A chave natural é o documento (CPF, CNPJ) ou o id
// externo da WeHandle, nunca um id interno: é por ela que um evento novo acha
// a linha que já existe.
// =============================================================================

/**
 * Funcionário, ao vivo, alimentado pelos webhooks de acesso e de alocação. A
 * chave é o CPF normalizado e não o `id` da WeHandle, que chega como número num
 * webhook e como texto noutro.
 */
export const wehandleFuncionario = tabela(
  "wehandle_funcionario",
  {
    /** CPF só com dígitos, 11 posições. Chave natural. */
    cpf: varchar("whf_cd_cpf", { length: T.cpf }).primaryKey(),

    /** O `funcionario.id` da WeHandle, guardado como texto. */
    idExterno: varchar("whf_cd_externo", { length: T.chave }),
    nome: varchar("whf_ds_nome", { length: T.nome }),

    /** Estado de acesso nas catracas. Nulo enquanto nenhum evento disse. */
    bloqueado: boolean("whf_fg_bloqueado"),
    /**
     * `max` porque o valor é a lista inteira de pendências concatenada, de
     * comprimento decidido na origem, e a coluna não entra em índice nenhum.
     */
    motivoBloqueio: text("whf_ds_motivo_bloqueio"),

    /** A unidade do último evento de acesso. */
    unidadeId: varchar("whf_cd_unidade", { length: T.chave }),
    unidadeNome: varchar("whf_ds_unidade_nome", { length: T.nome }),
    unidadeIdentidadeFiscal: varchar("whf_cd_unidade_identidade_fiscal", { length: T.identidadeFiscal }),

    criadoEm: timestamp("whf_dt_criacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    atualizadoEm: timestamp("whf_dt_atualizacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    /** Qual evento deixou a linha neste estado. Liga o retrato ao histórico. */
    ultimoEventoId: varchar("whe_cd_codigo", { length: T.id }),
    ultimoEventoEm: timestamp("whf_dt_ultimo_evento", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    index("idx_wehandle_funcionario_bloqueado").on(t.bloqueado),
    index("idx_wehandle_funcionario_atualizacao").on(t.atualizadoEm),
  ],
);

/**
 * Fornecedor, ao vivo. Três webhooks enchem partes diferentes da linha
 * (cadastro, conformidade diária, homologação), por isso cada bloco carrega a
 * própria data em vez de depender só do `atualizadoEm` da linha.
 */
export const wehandleFornecedor = tabela(
  "wehandle_fornecedor",
  {
    /** CNPJ (ou outro documento) só com dígitos. Chave natural. */
    identidadeFiscal: varchar("whr_cd_identidade_fiscal", { length: T.identidadeFiscal }).primaryKey(),
    tipoIdentidade: varchar("whr_ds_tipo_identidade", { length: T.enumerado }),

    idExterno: varchar("whr_cd_externo", { length: T.chave }),
    razaoSocial: varchar("whr_ds_razao_social", { length: T.nome }),
    nomeFantasia: varchar("whr_ds_nome_fantasia", { length: T.nome }),
    /** Texto porque a WeHandle não publica a lista de valores possíveis. */
    status: varchar("whr_ds_status", { length: T.enumerado }),
    categoriaId: varchar("whr_cd_categoria", { length: T.chave }),
    categoriaNome: varchar("whr_ds_categoria_nome", { length: T.nome }),

    /** JSON: país, estado e cidade vêm cada um com id, nome e código externo. */
    endereco: jsonb("whr_ds_endereco").$type<Record<string, unknown>>(),
    contatos: jsonb("whr_ds_contatos").$type<unknown[]>(),

    /** Resumo diário de conformidade e aderência, por serviço. */
    conformidade: jsonb("whr_ds_conformidade").$type<unknown[]>(),
    conformidadeAtualizadaEm: timestamp("whr_dt_conformidade", { withTimezone: true, precision: 3 }),

    homologado: boolean("whr_fg_homologado"),
    homologadoEm: timestamp("whr_dt_homologacao", { withTimezone: true, precision: 3 }),

    criadoEm: timestamp("whr_dt_criacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    atualizadoEm: timestamp("whr_dt_atualizacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    ultimoEventoId: varchar("whe_cd_codigo", { length: T.id }),
    ultimoEventoEm: timestamp("whr_dt_ultimo_evento", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    index("idx_wehandle_fornecedor_status").on(t.status),
    index("idx_wehandle_fornecedor_atualizacao").on(t.atualizadoEm),
  ],
);

/** Serviço (projeto), ao vivo. A chave é o id externo: não há documento. */
export const wehandleServico = tabela(
  "wehandle_servico",
  {
    idExterno: varchar("whs_cd_externo", { length: T.chave }).primaryKey(),
    nome: varchar("whs_ds_nome", { length: T.nome }),
    dataInicio: timestamp("whs_dt_inicio", { withTimezone: true, precision: 3 }),
    dataPrevistaTermino: timestamp("whs_dt_previsao_termino", { withTimezone: true, precision: 3 }),

    tipoAtividadeId: varchar("whs_cd_tipo_atividade", { length: T.chave }),
    tipoAtividadeDescricao: varchar("whs_ds_tipo_atividade", { length: T.nome }),

    unidadeIdentidadeFiscal: varchar("whs_cd_unidade_identidade_fiscal", { length: T.identidadeFiscal }),
    unidadeNome: varchar("whs_ds_unidade_nome", { length: T.nome }),

    gestores: jsonb("whs_ds_gestores").$type<unknown[]>(),

    criadoEm: timestamp("whs_dt_criacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    atualizadoEm: timestamp("whs_dt_atualizacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    ultimoEventoId: varchar("whe_cd_codigo", { length: T.id }),
    ultimoEventoEm: timestamp("whs_dt_ultimo_evento", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("idx_wehandle_servico_atualizacao").on(t.atualizadoEm)],
);

/**
 * Alocação de funcionário em serviço, ao vivo. Um par (funcionário, serviço)
 * tem uma linha só, que alterna entre alocado e desalocado.
 */
export const wehandleAlocacao = tabela(
  "wehandle_alocacao",
  {
    id: varchar("wha_cd_codigo", { length: T.id }).primaryKey(),
    funcionarioCpf: varchar("whf_cd_cpf", { length: T.cpf }).notNull(),
    servicoIdExterno: varchar("whs_cd_externo", { length: T.chave }).notNull(),

    alocado: boolean("wha_fg_alocado").notNull(),
    dataAlocacao: timestamp("wha_dt_alocacao", { withTimezone: true, precision: 3 }),
    dataDesalocacao: timestamp("wha_dt_desalocacao", { withTimezone: true, precision: 3 }),

    fornecedorIdentidadeFiscal: varchar("whr_cd_identidade_fiscal", { length: T.identidadeFiscal }),
    fornecedorNome: varchar("wha_ds_fornecedor_nome", { length: T.nome }),
    tomadorIdentidadeFiscal: varchar("wha_cd_tomador_identidade_fiscal", { length: T.identidadeFiscal }),
    tomadorNome: varchar("wha_ds_tomador_nome", { length: T.nome }),

    criadoEm: timestamp("wha_dt_criacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    atualizadoEm: timestamp("wha_dt_atualizacao", { withTimezone: true, precision: 3 }).notNull().default(agora),
    ultimoEventoId: varchar("whe_cd_codigo", { length: T.id }),
    ultimoEventoEm: timestamp("wha_dt_ultimo_evento", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    // O par é a chave natural; o `id` existe para as outras tabelas
    // referenciarem sem chave composta de texto.
    uniqueIndex("idx_wehandle_alocacao_par_unique").on(t.funcionarioCpf, t.servicoIdExterno),
    index("idx_wehandle_alocacao_servico").on(t.servicoIdExterno),
    index("idx_wehandle_alocacao_alocado").on(t.alocado),
  ],
);

// =============================================================================
// O que mudou
// =============================================================================

/**
 * Uma linha por campo que mudou durante uma consolidação. Só campos que
 * mudaram entram, e evento que não muda nada não gera linha (comum: o webhook
 * de conformidade chega todo dia com os mesmos números).
 */
export const wehandleAlteracao = tabela(
  "wehandle_alteracao",
  {
    id: varchar("wht_cd_codigo", { length: T.id }).primaryKey(),

    eventoId: varchar("whe_cd_codigo", { length: T.id }).notNull(),

    /** "funcionario" | "fornecedor" | "servico" | "alocacao". */
    entidade: varchar("wht_ds_entidade", { length: T.enumerado }).notNull(),
    /** A chave natural da entidade: CPF, CNPJ ou id externo. */
    chave: varchar("wht_cd_chave", { length: T.chave }).notNull(),

    campo: varchar("wht_ds_campo", { length: T.campo }).notNull(),
    /** Valores como texto: a comparação já foi feita, isto é para leitura. */
    de: text("wht_ds_de"),
    para: text("wht_ds_para"),

    /** A linha da entidade foi criada agora, e não apenas alterada. */
    novoRegistro: boolean("wht_fg_novo_registro").notNull().default(false),

    ocorridoEm: timestamp("wht_dt_ocorrido", { withTimezone: true, precision: 3 }).notNull().default(agora),
  },
  (t) => [
    index("idx_wehandle_alteracao_entidade").on(t.entidade, t.chave),
    index("idx_wehandle_alteracao_evento").on(t.eventoId),
    index("idx_wehandle_alteracao_ocorrido").on(t.ocorridoEm),
  ],
);

export type EventoWeHandle = typeof wehandleEvento.$inferSelect;
export type NovoEventoWeHandle = typeof wehandleEvento.$inferInsert;
export type FuncionarioWeHandle = typeof wehandleFuncionario.$inferSelect;
export type FornecedorWeHandle = typeof wehandleFornecedor.$inferSelect;
export type ServicoWeHandle = typeof wehandleServico.$inferSelect;
export type AlocacaoWeHandle = typeof wehandleAlocacao.$inferSelect;
export type AlteracaoWeHandle = typeof wehandleAlteracao.$inferSelect;

/** Tudo que o módulo declara. O `src/banco` reexporta a partir daqui. */
export const modelosWeHandle = {
  wehandleEvento,
  wehandleFuncionario,
  wehandleFornecedor,
  wehandleServico,
  wehandleAlocacao,
  wehandleAlteracao,
};
