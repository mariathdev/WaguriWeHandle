import { dataDoEvento } from "./envelope.ts";
import { interpretar } from "./eventos.ts";

/**
 * De payload recebido para campos do consolidado, sem tocar no banco.
 *
 * Um evento pode render mais de uma projeção (a alocação mexe no funcionário e
 * na alocação, a conformidade rende uma por fornecedor do array). Nenhuma
 * projeção apaga informação: só entram os campos que o evento afirma, senão o
 * webhook mais recente zeraria o que outro webhook tinha preenchido.
 */

export type Entidade = "funcionario" | "fornecedor" | "servico" | "alocacao";

export interface Projecao {
  entidade: Entidade;
  /** Chave natural: CPF, CNPJ ou id externo. Vazia significa "descartar". */
  chave: string;
  /** Só os campos que este evento afirma. Nunca o registro inteiro. */
  campos: Record<string, unknown>;
}

function data(valor: unknown): Date | null {
  if (typeof valor !== "string") return null;
  return dataDoEvento(valor);
}

function texto(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo.length > 0 ? limpo : null;
}

/** Descarta as chaves com valor `undefined`, que significam "não sei". */
function definidos(campos: Record<string, unknown>): Record<string, unknown> {
  const limpo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(campos)) {
    if (v !== undefined) limpo[k] = v;
  }
  return limpo;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- ver o comentário abaixo */
/**
 * `any` porque o tipo inferido pelo zod dos sete schemas, com `passthrough` e
 * `transform`, não se unifica num tipo útil. A forma já foi conferida por
 * `interpretar`, então a garantia vem da validação anterior, não da anotação.
 */
type Dados = any;

function deAcesso(d: Dados): Projecao[] {
  const cpf = texto(d.funcionario?.cpf);
  if (!cpf) return [];

  return [
    {
      entidade: "funcionario",
      chave: cpf,
      campos: definidos({
        idExterno: d.funcionario?.id ?? undefined,
        nome: d.funcionario?.nome ?? undefined,
        bloqueado: typeof d.bloqueado === "boolean" ? d.bloqueado : undefined,
        // O motivo acompanha o bloqueio: com o evento dizendo desbloqueado, o
        // motivo antigo sai, senão o consolidado exibe motivo de bloqueio para
        // quem não está bloqueado.
        motivoBloqueio:
          typeof d.bloqueado === "boolean"
            ? d.bloqueado
              ? (texto(d.motivoBloqueio) ?? null)
              : null
            : undefined,
        unidadeId: d.unidade?.id ?? undefined,
        unidadeNome: d.unidade?.nome ?? undefined,
        unidadeIdentidadeFiscal: d.unidade?.identidadeFiscal ?? undefined,
      }),
    },
  ];
}

function deAlocacao(d: Dados, alocado: boolean): Projecao[] {
  const cpf = texto(d.funcionario?.cpf);
  const servicoId = texto(d.servico?.id);
  if (!cpf || !servicoId) return [];

  const quando = data(d.data);

  const projecoes: Projecao[] = [
    {
      entidade: "funcionario",
      chave: cpf,
      // A alocação não toca em bloqueio, que é assunto do webhook de acesso.
      campos: definidos({
        idExterno: d.funcionario?.id ?? undefined,
        nome: d.funcionario?.nome ?? undefined,
      }),
    },
    {
      entidade: "alocacao",
      chave: `${cpf}:${servicoId}`,
      campos: definidos({
        funcionarioCpf: cpf,
        servicoIdExterno: servicoId,
        alocado,
        // A mesma data do payload significa alocação ou desalocação conforme o
        // evento, e por isso vai para uma coluna ou para a outra.
        dataAlocacao: alocado ? quando : undefined,
        dataDesalocacao: alocado ? undefined : quando,
        fornecedorIdentidadeFiscal: d.servico?.fornecedor?.identidadeFiscal ?? undefined,
        fornecedorNome: d.servico?.fornecedor?.nome ?? undefined,
        tomadorIdentidadeFiscal: d.servico?.tomador?.identidadeFiscal ?? undefined,
        tomadorNome: d.servico?.tomador?.nome ?? undefined,
      }),
    },
  ];

  // O serviço citado numa alocação ganha linha aqui para não ficar ausente até
  // o webhook de serviço chegar.
  projecoes.push({
    entidade: "servico",
    chave: servicoId,
    campos: definidos({ nome: d.servico?.nome ?? undefined }),
  });

  return projecoes;
}

function deServico(d: Dados): Projecao[] {
  const id = texto(d.projeto?.id);
  if (!id) return [];

  return [
    {
      entidade: "servico",
      chave: id,
      campos: definidos({
        nome: d.projeto?.nome ?? undefined,
        dataInicio: d.projeto?.dataInicio ? data(d.projeto.dataInicio) : undefined,
        dataPrevistaTermino: d.projeto?.dataPrevistaTermino
          ? data(d.projeto.dataPrevistaTermino)
          : undefined,
        tipoAtividadeId: d.projeto?.tipoAtividade?.id ?? undefined,
        tipoAtividadeDescricao: d.projeto?.tipoAtividade?.descricao ?? undefined,
        unidadeIdentidadeFiscal: d.projeto?.unidade?.identidadeFiscal ?? undefined,
        unidadeNome: d.projeto?.unidade?.nome ?? undefined,
        gestores: d.projeto?.gestores ?? undefined,
      }),
    },
  ];
}

function deFornecedor(d: Dados): Projecao[] {
  const identidade = texto(d.dadosBasicos?.identidadeFiscal);
  if (!identidade) return [];

  return [
    {
      entidade: "fornecedor",
      chave: identidade,
      campos: definidos({
        tipoIdentidade: d.dadosBasicos?.tipoIdentidade ?? undefined,
        idExterno: d.dadosBasicos?.id ?? undefined,
        razaoSocial: d.dadosBasicos?.razaoSocial ?? undefined,
        nomeFantasia: d.dadosBasicos?.nomeFantasia ?? undefined,
        status: d.dadosBasicos?.status ?? undefined,
        categoriaId: d.dadosBasicos?.categoria?.id ?? undefined,
        categoriaNome: d.dadosBasicos?.categoria?.nome ?? undefined,
        endereco: d.endereco ?? undefined,
        contatos: d.contatos ?? undefined,
      }),
    },
  ];
}

/**
 * Conformidade: o payload diário traz um array de fornecedores, e portanto N
 * projeções. A data de chegada fica numa coluna própria, separada do
 * `atualizadoEm` da linha, que o cadastro também move.
 */
function deConformidade(d: Dados): Projecao[] {
  if (!Array.isArray(d)) return [];

  const projecoes: Projecao[] = [];
  for (const item of d) {
    const cnpj = texto(item?.fornecedor?.cnpj);
    if (!cnpj) continue;

    projecoes.push({
      entidade: "fornecedor",
      chave: cnpj,
      campos: definidos({
        razaoSocial: item?.fornecedor?.razaoSocial ?? undefined,
        idExterno: item?.fornecedor?.idFornecedor ?? undefined,
        conformidade: item?.servicos ?? [],
        conformidadeAtualizadaEm: new Date(),
      }),
    });
  }
  return projecoes;
}

function deHomologacao(d: Dados): Projecao[] {
  const identidade = texto(d.fornecedor?.identidadeFiscal);
  if (!identidade) return [];

  return [
    {
      entidade: "fornecedor",
      chave: identidade,
      campos: definidos({
        tipoIdentidade: d.fornecedor?.tipoIdentidade ?? undefined,
        idExterno: d.fornecedor?.id ?? undefined,
        razaoSocial: d.fornecedor?.razaoSocial ?? undefined,
        homologado: true,
        homologadoEm: new Date(),
      }),
    },
  ];
}

/**
 * O que este evento afirma. Lista vazia (evento desconhecido, payload fora do
 * formato ou chave natural ausente) significa "nada a consolidar" e não é erro:
 * o evento segue no log e é marcado como processado.
 */
export function projetar(evento: string, payload: unknown): Projecao[] {
  const lido = interpretar(evento, payload);
  if (!lido.conhecido || !lido.valido) return [];

  switch (lido.evento) {
    case "funcionario:acesso:bloqueio:atualizado:v1":
      return deAcesso(lido.dados);
    case "funcionario:alocado:v1":
      return deAlocacao(lido.dados, true);
    case "funcionario:desalocado:v1":
      return deAlocacao(lido.dados, false);
    case "servico:atualizado:v1":
      return deServico(lido.dados);
    case "fornecedores:atualizado:v1":
      return deFornecedor(lido.dados);
    case "conformidade-aderencia:atualizado:v1":
      return deConformidade(lido.dados);
    case "homologacao:fornecedor-homologado:v1":
      return deHomologacao(lido.dados);
    default:
      return [];
  }
}
