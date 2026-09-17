import { type SQL, and, asc, count, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { AnyRelations } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { Envelope } from "./envelope.ts";
import { interpretar } from "./eventos.ts";
import {
  type AlteracaoWeHandle,
  type EventoWeHandle,
  wehandleAlocacao,
  wehandleAlteracao,
  wehandleEvento,
  wehandleFornecedor,
  wehandleFuncionario,
  wehandleServico,
} from "./models.ts";
import { type Entidade, type Projecao, projetar } from "./projecao.ts";

/**
 * Tudo que fala com o banco pelo módulo WeHandle passa por aqui; rota não monta
 * consulta. O genérico existe porque o Drizzle tipa a conexão pelas relações
 * declaradas no host, e assim o Contexto aceita uma conexão que também sirva
 * outras tabelas, sem conhecê-las.
 */
export class ContextoWeHandle<TRelacoes extends AnyRelations = AnyRelations> {
  /** Expostas para consulta pontual, não para uso rotineiro. */
  readonly eventos = wehandleEvento;
  readonly funcionarios = wehandleFuncionario;
  readonly fornecedores = wehandleFornecedor;
  readonly servicos = wehandleServico;
  readonly alocacoes = wehandleAlocacao;
  readonly alteracoes = wehandleAlteracao;

  constructor(private readonly db: NodePgDatabase<TRelacoes>) {}

  // ===========================================================================
  // Nível 1: o log
  // ===========================================================================

  /**
   * Grava a mensagem recebida: o índice único sobre `messageId` faz a
   * retentativa colidir, e o retorno diz se a mensagem era nova para quem chama
   * responder 200 sem reprocessar. A interpretação do payload só preenche os
   * campos de consulta e nunca impede a gravação: evento desconhecido e payload
   * fora do formato entram do mesmo jeito.
   */
  async registrarRecebimento(entrada: {
    envelope: Envelope;
    corpo: Record<string, unknown>;
    ipOrigem: string | null;
  }): Promise<{ novo: boolean; id: string }> {
    const { envelope } = entrada;
    const lido = interpretar(envelope.evento, envelope.payload);

    const id = Bun.randomUUIDv7();
    const inseridos = await this.db
      .insert(wehandleEvento)
      .values({
        id,
        messageId: envelope.messageId,
        evento: envelope.evento,
        eventoOrigem: envelope.eventoOrigem,
        idEmpresa: envelope.idEmpresa,
        dataEvento: envelope.dataEvento,
        conhecido: lido.conhecido,
        payloadValido: lido.conhecido && lido.valido,
        problemaDeFormato:
          lido.conhecido && !lido.valido ? lido.problema : null,
        corpo: entrada.corpo,
        ipOrigem: entrada.ipOrigem,
      })
      // A idempotência vem do índice único sobre `message_id`, e a colisão é o
      // caminho esperado: a plataforma reenvia a mesma mensagem até cinco
      // vezes. `do nothing` devolve zero linhas nesse caso.
      .onConflictDoNothing({ target: wehandleEvento.messageId })
      .returning({ id: wehandleEvento.id });

    const gravado = inseridos[0];
    if (gravado) return { novo: true, id: gravado.id };

    // Já existia: devolve o id da linha original, para a resposta carregar a
    // mesma referência da primeira entrega.
    const [existente] = await this.db
      .select({ id: wehandleEvento.id })
      .from(wehandleEvento)
      .limit(1)
      .where(eq(wehandleEvento.messageId, envelope.messageId));

    return { novo: false, id: existente?.id ?? id };
  }

  /**
   * Eventos ainda não consolidados, dos mais antigos para os mais novos.
   */
  async pendentesDeConsolidacao(limite = 50): Promise<EventoWeHandle[]> {
    return this.db
      .select()
      .from(wehandleEvento)
      .limit(limite)
      .where(
        and(
          isNull(wehandleEvento.processadoEm),
          // Depois de três falhas o evento sai da fila e fica visível no log em
          // vez de ocupar o worker em laço.
          lt(wehandleEvento.tentativasDeProcessamento, 3),
        ),
      )
      .orderBy(asc(wehandleEvento.recebidoEm));
  }

  async marcarConsolidado(eventoId: string): Promise<void> {
    await this.db
      .update(wehandleEvento)
      .set({ processadoEm: new Date(), erroProcessamento: null })
      .where(eq(wehandleEvento.id, eventoId));
  }

  async registrarFalhaDeConsolidacao(
    eventoId: string,
    erro: string,
  ): Promise<void> {
    // Lê e escreve em duas consultas: `tentativas + 1` na própria instrução
    // exigiria SQL cru. Duas varreduras concorrentes custam, no pior caso,
    // uma tentativa a mais.
    const [atual] = await this.db
      .select({ tentativas: wehandleEvento.tentativasDeProcessamento })
      .from(wehandleEvento)
      .limit(1)
      .where(eq(wehandleEvento.id, eventoId));
    await this.db
      .update(wehandleEvento)
      .set({
        erroProcessamento: erro.slice(0, 2000),
        tentativasDeProcessamento: (atual?.tentativas ?? 0) + 1,
      })
      .where(eq(wehandleEvento.id, eventoId));
  }

  async buscarEvento(messageId: string): Promise<EventoWeHandle | null> {
    const [achado] = await this.db
      .select()
      .from(wehandleEvento)
      .limit(1)
      .where(eq(wehandleEvento.messageId, messageId));
    return achado ?? null;
  }

  async listarEventos(filtros: {
    evento?: string;
    pagina: number;
    porPagina: number;
  }): Promise<{ itens: EventoWeHandle[]; total: number }> {
    const onde = filtros.evento
      ? eq(wehandleEvento.evento, filtros.evento)
      : undefined;

    const [itens, [totalizador]] = await Promise.all([
      this.db
        .select()
        .from(wehandleEvento)
        .where(onde)
        .orderBy(desc(wehandleEvento.recebidoEm))
        .offset((filtros.pagina - 1) * filtros.porPagina)
        .limit(filtros.porPagina),
      this.db.select({ total: count() }).from(wehandleEvento).where(onde),
    ]);

    return { itens, total: totalizador?.total ?? 0 };
  }

  /** Números para o endpoint de saúde da integração. */
  async resumo(): Promise<{
    total: number;
    pendentes: number;
    comFalha: number;
    desconhecidos: number;
    foraDoFormato: number;
    porEvento: { evento: string; total: number }[];
    ultimoRecebimento: Date | null;
  }> {
    // Uma contagem por condição: `count(*) filter` reduziria a uma varredura,
    // mas exigiria SQL cru, e a tabela não cresce o bastante para justificar.
    const contar = async (condicao?: SQL) => {
      const [linha] = await this.db
        .select({ total: count() })
        .from(wehandleEvento)
        .where(condicao);
      return linha?.total ?? 0;
    };
    const [total, pendentes, comFalha, desconhecidos, foraDoFormato, porEvento, [ultimo]] =
      await Promise.all([
        contar(),
        contar(isNull(wehandleEvento.processadoEm)),
        contar(isNotNull(wehandleEvento.erroProcessamento)),
        contar(eq(wehandleEvento.conhecido, false)),
        contar(and(eq(wehandleEvento.conhecido, true), eq(wehandleEvento.payloadValido, false))),
      this.db
        .select({ evento: wehandleEvento.evento, total: count() })
        .from(wehandleEvento)
        .groupBy(wehandleEvento.evento)
        .orderBy(desc(count())),
      this.db
        .select({ quando: wehandleEvento.recebidoEm })
        .from(wehandleEvento)
        .limit(1)
        .orderBy(desc(wehandleEvento.recebidoEm)),
    ]);

    return {
      total,
      pendentes,
      comFalha,
      desconhecidos,
      foraDoFormato,
      porEvento,
      ultimoRecebimento: ultimo?.quando ?? null,
    };
  }

  // ===========================================================================
  // Nível 2: o consolidado
  // ===========================================================================

  /**
   * Aplica um evento do log às tabelas de estado atual: procura a entidade,
   * compara campo a campo, grava o que mudou e cria a linha se não existir.
   * Tudo numa transação, para um evento que rende três projeções aplicar as
   * três ou nenhuma.
   */
  async consolidar(evento: EventoWeHandle): Promise<AlteracaoWeHandle[]> {
    const payload = (evento.corpo as { payload?: unknown }).payload ?? null;
    const projecoes = projetar(evento.evento, payload);

    if (projecoes.length === 0) {
      await this.marcarConsolidado(evento.id);
      return [];
    }

    const alteracoes: AlteracaoWeHandle[] = [];

    await this.db.transaction(async (tx) => {
      for (const projecao of projecoes) {
        alteracoes.push(...(await this.aplicarProjecao(tx, evento, projecao)));
      }

      await tx
        .update(wehandleEvento)
        .set({ processadoEm: new Date(), erroProcessamento: null })
        .where(eq(wehandleEvento.id, evento.id));
    });

    return alteracoes;
  }

  /**
   * Uma projeção: procura, compara, grava. A linha atual é lida antes da
   * escrita porque um upsert cego não produziria a diferença que alimenta
   * `wehandle_alteracao`.
   */
  private async aplicarProjecao(
    tx: NodePgDatabase<TRelacoes>,
    evento: EventoWeHandle,
    projecao: Projecao,
    segundaTentativa = false,
  ): Promise<AlteracaoWeHandle[]> {
    const { tabela, coluna } = this.alvo(projecao.entidade);

    const [atual] = await tx
      .select()
      .from(tabela)
      .limit(1)
      .where(eq(coluna, projecao.chave));

    const marcacao = {
      atualizadoEm: new Date(),
      ultimoEventoId: evento.id,
      ultimoEventoEm: evento.dataEvento ?? evento.recebidoEm,
    };

    const novoRegistro = atual === undefined;
    const diferencas = compararCampos(
      (atual ?? {}) as Record<string, unknown>,
      projecao.campos,
      novoRegistro,
    );

    if (novoRegistro) {
      try {
        await tx.insert(tabela).values({
          ...this.camposDeIdentidade(projecao),
          ...projecao.campos,
          ...marcacao,
        } as never);
      } catch (erro) {
        // Corrida entre duas consolidações da mesma entidade: ambas leem "não
        // existe" e ambas inserem. Quem chega depois refaz a projeção do zero,
        // porque reaproveitar a comparação feita contra o vazio duplicaria as
        // linhas de alteração. A garantia é o índice único, que dispensa trava
        // no banco (trava exigiria SQL à mão).
        if (!ehChaveDuplicada(erro) || segundaTentativa) throw erro;
        return this.aplicarProjecao(tx, evento, projecao, true);
      }
    } else if (diferencas.length > 0) {
      await tx
        .update(tabela)
        .set({ ...projecao.campos, ...marcacao } as never)
        .where(eq(coluna, projecao.chave));
    } else {
      // Nada mudou, mas a marcação entra assim mesmo: é o que distingue
      // "ninguém mandou nada sobre esta entidade" de "mandaram e estava tudo
      // igual", caso do webhook diário de conformidade.
      await tx
        .update(tabela)
        .set(marcacao as never)
        .where(eq(coluna, projecao.chave));
      return [];
    }

    if (diferencas.length === 0) return [];

    const linhas = diferencas.map((d) => ({
      id: Bun.randomUUIDv7(),
      eventoId: evento.id,
      entidade: projecao.entidade,
      chave: projecao.chave,
      campo: d.campo,
      de: d.de,
      para: d.para,
      novoRegistro,
      ocorridoEm: evento.dataEvento ?? evento.recebidoEm,
    }));

    return tx.insert(wehandleAlteracao).values(linhas).returning();
  }

  /** A tabela e a coluna-chave de cada entidade. */
  private alvo(entidade: Entidade): { tabela: PgTable; coluna: never } {
    switch (entidade) {
      case "funcionario":
        return {
          tabela: wehandleFuncionario as PgTable,
          coluna: wehandleFuncionario.cpf as never,
        };
      case "fornecedor":
        return {
          tabela: wehandleFornecedor as PgTable,
          coluna: wehandleFornecedor.identidadeFiscal as never,
        };
      case "servico":
        return {
          tabela: wehandleServico as PgTable,
          coluna: wehandleServico.idExterno as never,
        };
      case "alocacao":
        return {
          tabela: wehandleAlocacao as PgTable,
          coluna: wehandleAlocacao.id as never,
        };
    }
  }

  /**
   * Os campos que só existem na criação: a própria chave. Na alocação a chave
   * natural é o par (CPF, serviço) concatenado, gravado na coluna `id`.
   */
  private camposDeIdentidade(projecao: Projecao): Record<string, unknown> {
    switch (projecao.entidade) {
      case "funcionario":
        return { cpf: projecao.chave };
      case "fornecedor":
        return { identidadeFiscal: projecao.chave };
      case "servico":
        return { idExterno: projecao.chave };
      case "alocacao":
        return { id: projecao.chave };
    }
  }

  // ===========================================================================
  // Leitura do consolidado
  // ===========================================================================

  async funcionarioPorCpf(cpf: string) {
    const [achado] = await this.db
      .select()
      .from(wehandleFuncionario)
      .limit(1)
      .where(eq(wehandleFuncionario.cpf, cpf));
    return achado ?? null;
  }

  async fornecedorPorIdentidade(identidade: string) {
    const [achado] = await this.db
      .select()
      .from(wehandleFornecedor)
      .limit(1)
      .where(eq(wehandleFornecedor.identidadeFiscal, identidade));
    return achado ?? null;
  }

  /** O histórico de mudanças de uma entidade, do mais recente ao mais antigo. */
  async historico(
    entidade: Entidade,
    chave: string,
    limite = 100,
  ): Promise<AlteracaoWeHandle[]> {
    return this.db
      .select()
      .from(wehandleAlteracao)
      .limit(limite)
      .where(
        and(
          eq(wehandleAlteracao.entidade, entidade),
          eq(wehandleAlteracao.chave, chave),
        ),
      )
      .orderBy(desc(wehandleAlteracao.ocorridoEm));
  }
}

/**
 * Compara o que está gravado com o que o evento afirma, olhando só os campos
 * que a projeção trouxe: comparar campos que o evento não conhece acusaria
 * mudança onde não houve. Objeto e array são comparados por JSON, então a
 * ordem das chaves conta e um JSON reordenado na origem registra alteração.
 */
export function compararCampos(
  atual: Record<string, unknown>,
  novos: Record<string, unknown>,
  novoRegistro: boolean,
): { campo: string; de: string | null; para: string | null }[] {
  const mudou: { campo: string; de: string | null; para: string | null }[] = [];

  for (const [campo, valorNovo] of Object.entries(novos)) {
    const valorAtual = atual[campo];
    if (iguais(valorAtual, valorNovo)) continue;

    mudou.push({
      // Num registro novo não existe valor anterior.
      de: novoRegistro ? null : paraTexto(valorAtual),
      para: paraTexto(valorNovo),
      campo,
    });
  }

  return mudou;
}

function iguais(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;

  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Date || b instanceof Date) {
    return paraTexto(a) === paraTexto(b);
  }

  if (typeof a === "object" || typeof b === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  return String(a) === String(b);
}

function paraTexto(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === "object") return JSON.stringify(valor);
  return String(valor);
}

/**
 * `23505` é violação de unicidade no Postgres. O driver embrulha o erro, então
 * o código pode estar na causa.
 */
function ehChaveDuplicada(erro: unknown): boolean {
  const codigo =
    (erro as { code?: string })?.code ??
    (erro as { cause?: { code?: string } })?.cause?.code;
  return codigo === "23505";
}

