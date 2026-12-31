import { describe, expect, it } from "bun:test";

import { autenticar } from "./autenticacao.ts";
import { compararCampos } from "./contexto.ts";
import { esquemaDoEnvelope, normalizarEnvelope } from "./envelope.ts";
import {
  EXEMPLO_ACESSO,
  EXEMPLO_ALOCACAO,
  EXEMPLO_CONFORMIDADE,
  EXEMPLO_FORNECEDOR,
  EXEMPLO_HOMOLOGACAO,
  EXEMPLO_SERVICO,
  EXEMPLOS,
} from "./exemplos.ts";
import { EVENTOS, interpretar, isEventoConhecido } from "./eventos.ts";
import {
  normalizarCnpj,
  normalizarCpf,
  normalizarId,
  normalizarIdentidade,
} from "./identidade.ts";
import { projetar } from "./projecao.ts";

/**
 * O contrato com a WeHandle, exercitado contra os dados sintéticos (`exemplos.ts`).
 */

// ===========================================================================
// Envelope
// ===========================================================================

describe("envelope", () => {
  it("aceita os seis exemplos sintéticos", () => {
    for (const exemplo of EXEMPLOS) {
      const r = esquemaDoEnvelope.safeParse(exemplo);
      expect({ evento: exemplo.evento, ok: r.success }).toEqual({
        evento: exemplo.evento,
        ok: true,
      });
    }
  });

  it("aceita `evento_origem` com sublinhado, que só o de conformidade usa", () => {
    // O exemplo sintético traz o campo VAZIO, e vazio vira null com ou sem
    // suporte a snake_case: afirmar só sobre ele não prenderia comportamento
    // nenhum. O valor preenchido é o que prova a leitura da variante.
    const e = normalizarEnvelope(
      esquemaDoEnvelope.parse({ ...EXEMPLO_CONFORMIDADE, evento_origem: "conformidadeDiaria" }),
    );
    expect(e.eventoOrigem).toBe("conformidadeDiaria");
  });

  it("trata `evento_origem` vazio como ausente", () => {
    const e = normalizarEnvelope(esquemaDoEnvelope.parse(EXEMPLO_CONFORMIDADE));
    expect(e.eventoOrigem).toBeNull();
  });

  it("lê `eventoOrigem` nos outros cinco", () => {
    const e = normalizarEnvelope(esquemaDoEnvelope.parse(EXEMPLO_ACESSO));
    expect(e.eventoOrigem).toBe("acessoStatusUsuarioCriado");
  });

  it("aceita payload OBJETO e payload ARRAY", () => {
    const objeto = normalizarEnvelope(esquemaDoEnvelope.parse(EXEMPLO_ACESSO));
    const array = normalizarEnvelope(esquemaDoEnvelope.parse(EXEMPLO_CONFORMIDADE));
    expect(Array.isArray(objeto.payload)).toBe(false);
    expect(Array.isArray(array.payload)).toBe(true);
  });

  it("normaliza idEmpresa para texto, venha número ou texto", () => {
    expect(
      normalizarEnvelope(esquemaDoEnvelope.parse(EXEMPLO_ACESSO)).idEmpresa,
    ).toBe("81003");
    expect(
      normalizarEnvelope(
        esquemaDoEnvelope.parse({ ...EXEMPLO_ACESSO, idEmpresa: "81003" }),
      ).idEmpresa,
    ).toBe("81003");
  });

  it("exige messageId e evento, que são o mínimo de uma mensagem", () => {
    const { messageId: _m, ...semId } = EXEMPLO_ACESSO;
    const { evento: _e, ...semEvento } = EXEMPLO_ACESSO;
    expect(esquemaDoEnvelope.safeParse(semId).success).toBe(false);
    expect(esquemaDoEnvelope.safeParse(semEvento).success).toBe(false);
  });

  it("ACEITA campo desconhecido em vez de recusar", () => {
    // Recusar custaria uma hora até a retentativa deles.
    const r = esquemaDoEnvelope.safeParse({
      ...EXEMPLO_ACESSO,
      campoQueAindaNaoExiste: { qualquer: "coisa" },
    });
    expect(r.success).toBe(true);
  });

  it("data inválida ou absurda vira nulo, sem derrubar o recebimento", () => {
    for (const data of ["ontem", "", "1970-01-01T00:00:00Z", "2200-01-01T00:00:00Z"]) {
      const e = normalizarEnvelope(
        esquemaDoEnvelope.parse({ ...EXEMPLO_ACESSO, dataEvento: data }),
      );
      expect({ data, valor: e.dataEvento }).toEqual({ data, valor: null });
    }
  });
});

// ===========================================================================
// Identidades
// ===========================================================================

describe("identidades", () => {
  it("recupera o zero à esquerda do CNPJ de 13 dígitos", () => {
    // Três exemplos sintéticos trazem o CNPJ sem o zero: sem recuperar, a
    // mesma empresa vira duas.
    expect(normalizarCnpj("1000003000100")).toBe("01000003000100");
    expect(normalizarCnpj("1000006000100")).toBe("01000006000100");
  });

  it("tira a máscara do CNPJ formatado", () => {
    // O de conformidade manda formatado; os outros mandam só dígitos.
    expect(normalizarCnpj("01.000.005/0001-00")).toBe("01000005000100");
  });

  it("deixa em paz o CNPJ que já tem 14 dígitos", () => {
    expect(normalizarCnpj("01000002000100")).toBe("01000002000100");
  });

  it("não inventa documento a partir de valor curto demais", () => {
    // Completar "123" com zeros criaria um CNPJ que não é de ninguém.
    expect(normalizarCnpj("123")).toBe("123");
  });

  it("normaliza CPF e recupera zero à esquerda", () => {
    expect(normalizarCpf("01000000001")).toBe("01000000001");
    expect(normalizarCpf("1000000001")).toBe("01000000001");
    expect(normalizarCpf("000.000.000-01")).toBe("00000000001");
  });

  it("id vira texto, venha número ou texto", () => {
    // `funcionario.id` chega como número num webhook e como texto noutro.
    expect(normalizarId(81003)).toBe("81003");
    expect(normalizarId("81011")).toBe("81011");
    expect(normalizarId(null)).toBeNull();
    expect(normalizarId("")).toBeNull();
    expect(normalizarId(Number.NaN)).toBeNull();
  });

  it("tipo ausente é tratado como CNPJ, e o original fica guardado", () => {
    const r = normalizarIdentidade("1000003000100", null);
    expect(r.normalizada).toBe("01000003000100");
    expect(r.original).toBe("1000003000100");
    expect(r.tipo).toBe("CNPJ");
  });

  it("documento de tipo desconhecido passa intacto", () => {
    // O NIF é citado na documentação sem a regra de formato.
    const r = normalizarIdentidade("PT123456789", "NIF");
    expect(r.normalizada).toBe("PT123456789");
    expect(r.tipo).toBe("NIF");
  });
});

// ===========================================================================
// Eventos
// ===========================================================================

describe("registro de eventos", () => {
  it("conhece os sete nomes de evento documentados", () => {
    expect(Object.keys(EVENTOS)).toHaveLength(7);
    for (const exemplo of EXEMPLOS) {
      expect({ e: exemplo.evento, conhecido: isEventoConhecido(exemplo.evento) }).toEqual(
        { e: exemplo.evento, conhecido: true },
      );
    }
  });

  it("interpreta os seis exemplos sintéticos sem erro de formato", () => {
    for (const exemplo of EXEMPLOS) {
      const r = interpretar(exemplo.evento, exemplo.payload);
      expect({
        evento: exemplo.evento,
        conhecido: r.conhecido,
        valido: r.conhecido ? r.valido : null,
        problema: r.conhecido && !r.valido ? r.problema : null,
      }).toEqual({
        evento: exemplo.evento,
        conhecido: true,
        valido: true,
        problema: null,
      });
    }
  });

  it("evento desconhecido NÃO é erro: é guardado assim mesmo", () => {
    // Quando a WeHandle publicar `:v2`, o nome muda e o registro deixa de
    // reconhecer; o recebimento não pode parar por isso.
    const r = interpretar("fornecedores:atualizado:v2", EXEMPLO_FORNECEDOR.payload);
    expect(r.conhecido).toBe(false);
  });

  it("payload fora do formato é reportado, não lançado", () => {
    const r = interpretar("funcionario:acesso:bloqueio:atualizado:v1", {
      funcionario: "texto onde devia ser objeto",
    });
    expect(r.conhecido).toBe(true);
    expect(r.conhecido && r.valido).toBe(false);
    expect(r.conhecido && !r.valido && r.problema).toContain("funcionario");
  });

  it("campo extra dentro do payload passa", () => {
    const r = interpretar("funcionario:acesso:bloqueio:atualizado:v1", {
      ...EXEMPLO_ACESSO.payload,
      campoNovo: 123,
    });
    expect(r.conhecido && r.valido).toBe(true);
  });

  it("aceita `nomeCompleto`, a grafia da lista de campos da documentação", () => {
    // O exemplo sintético usa `nome` e a lista de campos usa `nomeCompleto`.
    const r = interpretar("funcionario:acesso:bloqueio:atualizado:v1", {
      funcionario: { id: 1, cpf: "00000000001", nomeCompleto: "Alex Exemplo" },
      unidade: { id: 1, nome: "X", cnpj: "01000002000100" },
      bloqueado: false,
    });
    expect(r.conhecido && r.valido).toBe(true);
    const dados = r.conhecido && r.valido ? (r.dados as any) : null;
    expect(dados.funcionario.nome).toBe("Alex Exemplo");
  });

  it("aceita a chave de segurança ACENTUADA da conformidade", () => {
    const r = interpretar(
      "conformidade-aderencia:atualizado:v1",
      EXEMPLO_CONFORMIDADE.payload,
    );
    expect(r.conhecido && r.valido).toBe(true);
    const dados = r.conhecido && r.valido ? (r.dados as any) : null;
    // Normalizada para `seguranca`, sem acento, na leitura.
    expect(dados[0].servicos[0].documentos.seguranca[0].conforme).toBe(7);
  });
});

// ===========================================================================
// Projeção
// ===========================================================================

describe("projeção para o consolidado", () => {
  it("acesso projeta o funcionário, com bloqueio e motivo", () => {
    const p = projetar(EXEMPLO_ACESSO.evento, EXEMPLO_ACESSO.payload);
    expect(p).toHaveLength(1);
    expect(p[0]!.entidade).toBe("funcionario");
    expect(p[0]!.chave).toBe("00000000001");
    expect(p[0]!.campos.bloqueado).toBe(true);
    expect(p[0]!.campos.nome).toBe("Alex Exemplo");
    expect(p[0]!.campos.unidadeIdentidadeFiscal).toBe("01000002000100");
  });

  it("desbloqueio LIMPA o motivo", () => {
    // Sem isso o consolidado mostraria motivo de bloqueio, o da última vez,
    // para quem não está bloqueado.
    const p = projetar(EXEMPLO_ACESSO.evento, {
      ...EXEMPLO_ACESSO.payload,
      bloqueado: false,
    });
    expect(p[0]!.campos.bloqueado).toBe(false);
    expect(p[0]!.campos.motivoBloqueio).toBeNull();
  });

  it("alocação projeta funcionário, alocação e serviço", () => {
    const p = projetar(EXEMPLO_ALOCACAO.evento, EXEMPLO_ALOCACAO.payload);
    const entidades = p.map((x) => x.entidade).sort();
    expect(entidades).toEqual(["alocacao", "funcionario", "servico"]);

    const alocacao = p.find((x) => x.entidade === "alocacao")!;
    expect(alocacao.campos.alocado).toBe(true);
    expect(alocacao.campos.dataAlocacao).toBeInstanceOf(Date);
    // A mesma data significa outra coisa na desalocação.
    expect(alocacao.campos.dataDesalocacao).toBeUndefined();
    expect(alocacao.campos.fornecedorIdentidadeFiscal).toBe("01000003000100");
  });

  it("desalocação usa a MESMA data no campo de desalocação", () => {
    const p = projetar("funcionario:desalocado:v1", EXEMPLO_ALOCACAO.payload);
    const alocacao = p.find((x) => x.entidade === "alocacao")!;
    expect(alocacao.campos.alocado).toBe(false);
    expect(alocacao.campos.dataDesalocacao).toBeInstanceOf(Date);
    expect(alocacao.campos.dataAlocacao).toBeUndefined();
  });

  it("nenhuma projeção escreve campo que o evento não conhece", () => {
    // A regra central do nível consolidado: um webhook nunca apaga o que outro
    // preencheu. Um campo ausente do payload não pode chegar ao consolidado,
    // nem como `undefined` nem como `null`, porque null APAGA no banco.
    // Os campos que o payload traz vazios de propósito ficam de fora: neles o
    // null é a informação (desbloqueio limpa o motivo).
    const nuloLegitimo = new Set(["motivoBloqueio", "dataDesalocacao"]);
    for (const exemplo of EXEMPLOS) {
      for (const projecao of projetar(exemplo.evento, exemplo.payload)) {
        for (const [campo, valor] of Object.entries(projecao.campos)) {
          if (nuloLegitimo.has(campo)) continue;
          expect(`${exemplo.evento}.${campo}=${String(valor)}`).not.toContain(
            "=undefined",
          );
          expect(`${exemplo.evento}.${campo}=${String(valor)}`).not.toContain("=null");
        }
      }
    }
  });

  it("a alocação chaveia o funcionário pelo CPF, não pelo id externo", () => {
    // Chave divergente entre webhooks quebra a premissa do nível consolidado:
    // a mesma pessoa viraria duas linhas, e a consulta por CPF devolveria a
    // que não tem o bloqueio.
    const p = projetar(EXEMPLO_ALOCACAO.evento, EXEMPLO_ALOCACAO.payload);
    const funcionario = p.find((x) => x.entidade === "funcionario")!;
    expect(funcionario.chave).toBe("00000000004");

    const doAcesso = projetar(EXEMPLO_ACESSO.evento, EXEMPLO_ACESSO.payload)
      .find((x) => x.entidade === "funcionario")!;
    expect(doAcesso.chave).toBe("00000000001");
  });

  it("alocação NÃO toca no bloqueio do funcionário", () => {
    // Bloqueio é assunto do webhook de acesso: escrever aqui faria o evento
    // mais recente apagar o que o outro webhook disse.
    const p = projetar(EXEMPLO_ALOCACAO.evento, EXEMPLO_ALOCACAO.payload);
    const funcionario = p.find((x) => x.entidade === "funcionario")!;
    // `in` não basta: se a projeção passasse a gravar null explícito, a chave
    // existiria e o campo seria APAGADO no consolidado. O que não pode haver é
    // o campo, com qualquer valor.
    expect(Object.keys(funcionario.campos)).not.toContain("bloqueado");
    expect(Object.keys(funcionario.campos)).not.toContain("motivoBloqueio");
  });

  it("serviço projeta datas como Date e mantém os gestores", () => {
    const p = projetar(EXEMPLO_SERVICO.evento, EXEMPLO_SERVICO.payload);
    expect(p).toHaveLength(1);
    expect(p[0]!.chave).toBe("81011");
    expect(p[0]!.campos.dataInicio).toBeInstanceOf(Date);
    expect(p[0]!.campos.unidadeIdentidadeFiscal).toBe("01000003000100");
    expect(Array.isArray(p[0]!.campos.gestores)).toBe(true);
  });

  it("fornecedor projeta cadastro, endereço e contatos", () => {
    const p = projetar(EXEMPLO_FORNECEDOR.evento, EXEMPLO_FORNECEDOR.payload);
    expect(p).toHaveLength(1);
    expect(p[0]!.chave).toBe("01000003000100");
    expect(p[0]!.campos.razaoSocial).toBe("Aurora Demo Ltda.");
    expect(p[0]!.campos.status).toBe("ATIVO");
    expect(p[0]!.campos.categoriaNome).toBe("Operações");
  });

  it("conformidade rende UMA projeção por fornecedor do array", () => {
    const p = projetar(EXEMPLO_CONFORMIDADE.evento, EXEMPLO_CONFORMIDADE.payload);
    expect(p).toHaveLength(1);
    expect(p[0]!.entidade).toBe("fornecedor");
    // A chave vem do CNPJ formatado, já normalizado.
    expect(p[0]!.chave).toBe("01000005000100");
    expect(Array.isArray(p[0]!.campos.conformidade)).toBe(true);
  });

  it("conformidade NÃO apaga o cadastro do fornecedor", () => {
    // Ela chega todo dia e só sabe de números: escrever status ou endereço
    // apagaria o que o webhook de cadastro preencheu.
    const p = projetar(EXEMPLO_CONFORMIDADE.evento, EXEMPLO_CONFORMIDADE.payload);
    expect(Object.keys(p[0]!.campos)).not.toContain("status");
    expect(Object.keys(p[0]!.campos)).not.toContain("endereco");
  });

  it("homologação marca o fornecedor como homologado", () => {
    const p = projetar(EXEMPLO_HOMOLOGACAO.evento, EXEMPLO_HOMOLOGACAO.payload);
    expect(p).toHaveLength(1);
    expect(p[0]!.chave).toBe("01000006000100");
    expect(p[0]!.campos.homologado).toBe(true);
  });

  it("evento sem a chave natural não projeta nada, e isso não é erro", () => {
    const p = projetar("funcionario:acesso:bloqueio:atualizado:v1", {
      funcionario: { id: 1 },
      unidade: { id: 1 },
      bloqueado: true,
    });
    expect(p).toEqual([]);
  });

  it("evento desconhecido não projeta nada", () => {
    expect(projetar("algo:novo:v9", { qualquer: "coisa" })).toEqual([]);
  });
});

// ===========================================================================
// Comparação de campos
// ===========================================================================

describe("compararCampos", () => {
  it("acusa só o que mudou", () => {
    const d = compararCampos(
      { nome: "Ana", bloqueado: false, unidadeNome: "X" },
      { nome: "Ana Paula", bloqueado: false },
      false,
    );
    expect(d).toHaveLength(1);
    expect(d[0]).toEqual({ campo: "nome", de: "Ana", para: "Ana Paula" });
  });

  it("ignora campo que a projeção não trouxe", () => {
    // Comparar campo que a projeção não conhece acusaria mudança onde não houve.
    const d = compararCampos({ nome: "Ana", cargo: "Tec" }, { nome: "Ana" }, false);
    expect(d).toEqual([]);
  });

  it("num registro NOVO o valor anterior é nulo", () => {
    const d = compararCampos({}, { nome: "Ana" }, true);
    expect(d[0]).toEqual({ campo: "nome", de: null, para: "Ana" });
  });

  it("compara data por instante, não por identidade de objeto", () => {
    const quando = new Date("2025-02-02T12:00:00.000Z");
    const igual = new Date("2025-02-02T12:00:00.000Z");
    expect(compararCampos({ d: quando }, { d: igual }, false)).toEqual([]);
  });

  it("compara objeto e array por conteúdo", () => {
    expect(
      compararCampos({ g: [{ id: "1" }] }, { g: [{ id: "1" }] }, false),
    ).toEqual([]);
    expect(
      compararCampos({ g: [{ id: "1" }] }, { g: [{ id: "2" }] }, false),
    ).toHaveLength(1);
  });

  it("nulo e indefinido são a mesma ausência", () => {
    expect(compararCampos({ x: null }, { x: undefined }, false)).toEqual([]);
  });
});

// ===========================================================================
// Autenticação
// ===========================================================================

describe("autenticação", () => {
  const segredo = "um-segredo-com-mais-de-32-caracteres-aqui";
  const comToken = (valor: string) => new Headers({ authorization: valor });

  it("aceita o token certo com Bearer", () => {
    expect(autenticar(comToken(`Bearer ${segredo}`), { segredo }).ok).toBe(true);
  });

  it("aceita `bearer` minúsculo", () => {
    // O painel deles não normaliza o prefixo.
    expect(autenticar(comToken(`bearer ${segredo}`), { segredo }).ok).toBe(true);
  });

  it("recusa token errado", () => {
    const r = autenticar(comToken("Bearer outro-token-qualquer"), { segredo });
    expect(r).toEqual({ ok: false, motivo: "invalido" });
  });

  it("recusa o token cru, sem o prefixo Bearer", () => {
    // Com `comPrefixoBearer` no padrão, o formato do cabeçalho faz parte da
    // checagem: aceitar o valor puro dissolveria a distinção entre os modos.
    expect(autenticar(comToken(segredo), { segredo }).ok).toBe(false);
  });

  it("recusa outros esquemas de autenticação", () => {
    expect(autenticar(comToken(`Basic ${segredo}`), { segredo }).ok).toBe(false);
    expect(autenticar(comToken(`Token ${segredo}`), { segredo }).ok).toBe(false);
  });

  it("aceita o token cru quando configurado sem Bearer", () => {
    const config = { segredo, comPrefixoBearer: false };
    expect(autenticar(comToken(segredo), config).ok).toBe(true);
  });

  it("recusa cabeçalho ausente", () => {
    expect(autenticar(new Headers(), { segredo })).toEqual({
      ok: false,
      motivo: "ausente",
    });
  });

  it("DESLIGA o endpoint quando não há segredo configurado", () => {
    // Webhook público sem autenticação aceitaria evento de qualquer origem.
    expect(autenticar(comToken("Bearer seja-o-que-for"), { segredo: "" })).toEqual({
      ok: false,
      motivo: "sem-segredo-configurado",
    });
  });

  it("aceita token puro quando configurado sem Bearer", () => {
    expect(
      autenticar(comToken(segredo), { segredo, comPrefixoBearer: false }).ok,
    ).toBe(true);
  });

  it("aceita cabeçalho com outro nome", () => {
    const h = new Headers({ "x-webhook-token": segredo });
    expect(
      autenticar(h, { segredo, cabecalho: "x-webhook-token", comPrefixoBearer: false })
        .ok,
    ).toBe(true);
  });

  it("recusa Bearer sem token depois", () => {
    expect(autenticar(comToken("Bearer"), { segredo }).ok).toBe(false);
    expect(autenticar(comToken("Bearer   "), { segredo }).ok).toBe(false);
  });

  it("token de tamanho diferente não derruba a comparação", () => {
    // `timingSafeEqual` lança com tamanhos diferentes, e tratar a exceção como
    // "inválido" vazaria o comprimento: os dois lados passam por SHA-256 antes.
    for (const tentativa of ["a", "a".repeat(500), ""]) {
      expect(() =>
        autenticar(comToken(`Bearer ${tentativa}`), { segredo }),
      ).not.toThrow();
    }
  });
});
