/**
 * Integração com os webhooks da WeHandle. O log cru é a fonte da verdade e as
 * tabelas de estado atual são a projeção dele, reconstruível por reprocessamento.
 * Documentação em `docs/WEHANDLE.md`.
 */

export {
  autenticar,
  type ConfiguracaoDeAutenticacao,
  type ResultadoDaAutenticacao,
} from "./autenticacao.ts";

export { compararCampos, ContextoWeHandle } from "./contexto.ts";

export {
  dataDoEvento,
  type Envelope,
  type EnvelopeCru,
  esquemaDoEnvelope,
  normalizarEnvelope,
} from "./envelope.ts";

export {
  EXEMPLO_ACESSO,
  EXEMPLO_ALOCACAO,
  EXEMPLO_CONFORMIDADE,
  EXEMPLO_FORNECEDOR,
  EXEMPLO_HOMOLOGACAO,
  EXEMPLO_SERVICO,
  EXEMPLOS,
} from "./exemplos.ts";

export {
  EVENTOS,
  type Interpretacao,
  interpretar,
  isEventoConhecido,
  type NomeDeEvento,
  payloadAcesso,
  payloadAlocacao,
  payloadConformidade,
  payloadFornecedor,
  payloadHomologacao,
  payloadServico,
} from "./eventos.ts";

export {
  apenasDigitos,
  type IdentidadeFiscal,
  normalizarCnpj,
  normalizarCpf,
  normalizarId,
  normalizarIdentidade,
} from "./identidade.ts";

export {
  type AlocacaoWeHandle,
  type AlteracaoWeHandle,
  type EventoWeHandle,
  type FornecedorWeHandle,
  type FuncionarioWeHandle,
  modelosWeHandle,
  type NovoEventoWeHandle,
  type ServicoWeHandle,
  wehandleAlocacao,
  wehandleAlteracao,
  wehandleEvento,
  wehandleFornecedor,
  wehandleFuncionario,
  wehandleServico,
} from "./models.ts";

export { type Entidade, type Projecao, projetar } from "./projecao.ts";

export { criarRotasWeHandle, type OpcoesDasRotas } from "./rotas.ts";
