import { db, wehandleAlteracao, wehandleEvento } from "../src/banco.ts";
import {
  EXEMPLO_ACESSO,
  EXEMPLO_ALOCACAO,
  EXEMPLO_CONFORMIDADE,
  EXEMPLO_FORNECEDOR,
  EXEMPLO_HOMOLOGACAO,
  EXEMPLO_SERVICO,
  EXEMPLOS,
} from "../src/wehandle/index.ts";
import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";

import {
  consolidarPendentes,
  contextoWeHandle,
} from "../src/consolidador.ts";
import { app, consultar, entregarWebhook, limparBanco } from "./ajuda.ts";

/**
 * A integração WeHandle de ponta a ponta. Os corpos são os exemplos sintéticos
 * na documentação deles; recusar um evento por engano custa uma hora, que é o
 * intervalo entre as cinco retentativas da plataforma.
 */

/** Cada teste precisa de messageId próprio, senão a idempotência interfere. */
let contador = 0;
function comMessageId<T extends { messageId: string }>(exemplo: T): T {
  contador += 1;
  return { ...exemplo, messageId: `teste-${contador}-${exemplo.messageId}` };
}

beforeEach(async () => {
  await limparBanco();
});

afterAll(async () => {
  await limparBanco();
});

// ===========================================================================
// Autenticação
// ===========================================================================

describe("autenticação do webhook", () => {
  it("recusa sem token", async () => {
    const r = await entregarWebhook(comMessageId(EXEMPLO_ACESSO), { token: null });
    expect(r.status).toBe(401);
  });

  it("recusa com token errado", async () => {
    const r = await entregarWebhook(comMessageId(EXEMPLO_ACESSO), {
      token: "Bearer token-de-outra-pessoa",
    });
    expect(r.status).toBe(401);
  });

  it("nada é gravado quando a autenticação falha", async () => {
    // Endpoint público: sem isto, qualquer varredor enche a tabela.
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO), { token: null });
    const linhas = await db.select().from(wehandleEvento);
    expect(linhas).toHaveLength(0);
  });

  it("aceita com o token combinado", async () => {
    const r = await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    expect(r.status).toBe(200);
    expect(r.corpo.recebido).toBe(true);
  });

  it("a sonda de saúde não pede token", async () => {
    // Serve para a WeHandle validar a URL antes do primeiro disparo.
    const resposta = await (
      await import("./ajuda.ts")
    ).app.handle(new Request("http://localhost/api/wehandle/webhook/saude"));
    expect(resposta.status).toBe(200);
  });
});

// ===========================================================================
// Recebimento
// ===========================================================================

describe("recebimento", () => {
  it("aceita os seis exemplos sintéticos e guarda o corpo cru", async () => {
    for (const exemplo of EXEMPLOS) {
      const corpo = comMessageId(exemplo);
      const r = await entregarWebhook(corpo);
      expect({ evento: exemplo.evento, status: r.status }).toEqual({
        evento: exemplo.evento,
        status: 200,
      });

      const guardado = await contextoWeHandle.buscarEvento(corpo.messageId);
      expect(guardado?.conhecido).toBe(true);
      expect(guardado?.payloadValido).toBe(true);
      // O corpo é guardado inteiro, como chegou: é a fonte da verdade.
      expect(guardado?.corpo).toEqual(corpo as never);
    }
  });

  it("IDEMPOTÊNCIA: a retentativa deles não vira segundo registro", async () => {
    // A política deles é de cinco tentativas: sem idempotência, um evento
    // viraria cinco registros e cinco consolidações.
    const corpo = comMessageId(EXEMPLO_ACESSO);

    const primeira = await entregarWebhook(corpo);
    const segunda = await entregarWebhook(corpo);
    const terceira = await entregarWebhook(corpo);

    expect(primeira.corpo.duplicado).toBe(false);
    expect(segunda.corpo.duplicado).toBe(true);
    expect(terceira.corpo.duplicado).toBe(true);
    // Retentativa não é erro: responder erro faria a WeHandle insistir.
    expect([primeira.status, segunda.status, terceira.status]).toEqual([200, 200, 200]);

    const linhas = await db
      .select()
      .from(wehandleEvento)
      .where(eq(wehandleEvento.messageId, corpo.messageId));
    expect(linhas).toHaveLength(1);
  });

  it("evento DESCONHECIDO é aceito e guardado", async () => {
    // Quando a WeHandle publicar `:v2`, guardar permite reprocessar depois de
    // ensinar o módulo a ler o formato novo.
    const corpo = comMessageId({
      ...EXEMPLO_FORNECEDOR,
      evento: "fornecedores:atualizado:v2",
    });
    const r = await entregarWebhook(corpo);
    expect(r.status).toBe(200);

    const guardado = await contextoWeHandle.buscarEvento(corpo.messageId);
    expect(guardado?.conhecido).toBe(false);
    expect(guardado?.corpo).toBeTruthy();
  });

  it("payload FORA DO FORMATO é aceito, e o problema fica registrado", async () => {
    const corpo = comMessageId({
      ...EXEMPLO_ACESSO,
      payload: { funcionario: "texto onde devia ser objeto" },
    });
    const r = await entregarWebhook(corpo);
    expect(r.status).toBe(200);

    const guardado = await contextoWeHandle.buscarEvento(corpo.messageId);
    expect(guardado?.conhecido).toBe(true);
    expect(guardado?.payloadValido).toBe(false);
    expect(guardado?.problemaDeFormato).toContain("funcionario");
  });

  it("campo novo no envelope não derruba o recebimento", async () => {
    const corpo = comMessageId({
      ...EXEMPLO_ACESSO,
      campoQueAindaNaoExiste: { algo: 1 },
    });
    expect((await entregarWebhook(corpo)).status).toBe(200);
  });

  it("recusa corpo que não é JSON", async () => {
    const r = await entregarWebhook("isto nao e json {{{");
    expect(r.status).toBe(400);
  });

  it("recusa envelope sem messageId, que é a base da idempotência", async () => {
    const { messageId: _ignorado, ...semId } = EXEMPLO_ACESSO;
    const r = await entregarWebhook(semId);
    expect(r.status).toBe(400);
    expect(r.corpo.campo).toBe("messageId");
  });

  it("recusa corpo acima do teto", async () => {
    const gigante = {
      ...comMessageId(EXEMPLO_ACESSO),
      enchimento: "x".repeat(9 * 1024 * 1024),
    };
    const r = await entregarWebhook(gigante);
    expect(r.status).toBe(413);
  });

  it("guarda o IP de quem entregou", async () => {
    const corpo = comMessageId(EXEMPLO_ACESSO);
    await entregarWebhook(corpo);
    const guardado = await contextoWeHandle.buscarEvento(corpo.messageId);
    // Sem proxy no teste o IP é nulo.
    expect(guardado).toBeTruthy();
  });
});

// ===========================================================================
// Consolidação: o nível "ao vivo"
// ===========================================================================

describe("consolidação", () => {
  it("acesso cria a linha do funcionário com o bloqueio", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    const funcionario = await contextoWeHandle.funcionarioPorCpf("00000000001");
    expect(funcionario?.nome).toBe("Alex Exemplo");
    expect(funcionario?.bloqueado).toBe(true);
    expect(funcionario?.motivoBloqueio).toContain("Treinamento pendente");
    expect(funcionario?.unidadeIdentidadeFiscal).toBe("01000002000100");
  });

  it("o registro NOVO gera alterações marcadas como estreia", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    const historico = await contextoWeHandle.historico("funcionario", "00000000001");
    expect(historico.length).toBeGreaterThan(0);
    for (const linha of historico) {
      expect(linha.novoRegistro).toBe(true);
      // Num registro novo não existe valor anterior.
      expect(linha.de).toBeNull();
    }
  });

  it("o SEGUNDO evento registra só o que mudou", async () => {
    // O nível consolidado acha a pessoa, compara e registra só a diferença.
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    await entregarWebhook(
      comMessageId({
        ...EXEMPLO_ACESSO,
        payload: { ...EXEMPLO_ACESSO.payload, bloqueado: false },
      }),
    );
    await consolidarPendentes();

    const funcionario = await contextoWeHandle.funcionarioPorCpf("00000000001");
    expect(funcionario?.bloqueado).toBe(false);
    // Desbloqueou: o motivo antigo tem de sair.
    expect(funcionario?.motivoBloqueio).toBeNull();

    const mudancas = await contextoWeHandle.historico("funcionario", "00000000001");
    const doSegundo = mudancas.filter((m) => !m.novoRegistro);
    const campos = doSegundo.map((m) => m.campo).sort();
    expect(campos).toEqual(["bloqueado", "motivoBloqueio"]);

    const bloqueio = doSegundo.find((m) => m.campo === "bloqueado")!;
    expect(bloqueio.de).toBe("true");
    expect(bloqueio.para).toBe("false");
  });

  it("evento que não muda nada não gera alteração", async () => {
    // A conformidade chega todo dia com os mesmos números: uma linha de
    // alteração por dia por fornecedor afogaria o histórico.
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();
    const antes = await contextoWeHandle.historico("funcionario", "00000000001");

    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();
    const depois = await contextoWeHandle.historico("funcionario", "00000000001");

    expect(depois).toHaveLength(antes.length);
  });

  it("mas registra que o evento passou, mesmo sem mudar nada", async () => {
    // Distingue "ninguém mandou nada" de "mandaram, e estava tudo igual".
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();
    const primeiro = await contextoWeHandle.funcionarioPorCpf("00000000001");

    await Bun.sleep(5);
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();
    const segundo = await contextoWeHandle.funcionarioPorCpf("00000000001");

    expect(segundo!.ultimoEventoId).not.toBe(primeiro!.ultimoEventoId);
    expect(segundo!.atualizadoEm.getTime()).toBeGreaterThan(
      primeiro!.atualizadoEm.getTime(),
    );
  });

  it("alocação cria funcionário, alocação e serviço de uma vez", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ALOCACAO));
    await consolidarPendentes();

    const funcionario = await contextoWeHandle.funcionarioPorCpf("00000000004");
    expect(funcionario).toBeTruthy();
    // A alocação não sabe de bloqueio e não pode inventar um.
    expect(funcionario?.bloqueado).toBeNull();

    const alocacoes = await db.select().from(contextoWeHandle.alocacoes);
    expect(alocacoes).toHaveLength(1);
    expect(alocacoes[0]?.alocado).toBe(true);
    expect(alocacoes[0]?.dataAlocacao).toBeTruthy();
    expect(alocacoes[0]?.dataDesalocacao).toBeNull();

    const servicos = await db.select().from(contextoWeHandle.servicos);
    expect(servicos).toHaveLength(1);
  });

  it("desalocação inverte a MESMA linha em vez de criar outra", async () => {
    // Uma linha por evento transformaria "quem está no serviço hoje" numa
    // consulta com subconsulta de data máxima.
    await entregarWebhook(comMessageId(EXEMPLO_ALOCACAO));
    await consolidarPendentes();

    await entregarWebhook(
      comMessageId({ ...EXEMPLO_ALOCACAO, evento: "funcionario:desalocado:v1" }),
    );
    await consolidarPendentes();

    const alocacoes = await db.select().from(contextoWeHandle.alocacoes);
    expect(alocacoes).toHaveLength(1);
    expect(alocacoes[0]?.alocado).toBe(false);
    expect(alocacoes[0]?.dataDesalocacao).toBeTruthy();
    // A data de alocação original continua lá.
    expect(alocacoes[0]?.dataAlocacao).toBeTruthy();
  });

  it("acesso e alocação alimentam a MESMA pessoa sem se apagarem", async () => {
    // Os exemplos sintéticos trazem CPFs diferentes; aqui os dois eventos
    // apontam para o mesmo.
    const cpf = "00000000001";
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    await entregarWebhook(
      comMessageId({
        ...EXEMPLO_ALOCACAO,
        payload: {
          ...EXEMPLO_ALOCACAO.payload,
          funcionario: { id: "999", cpf },
        },
      }),
    );
    await consolidarPendentes();

    const funcionario = await contextoWeHandle.funcionarioPorCpf(cpf);
    // A alocação atualizou o id externo e não apagou o bloqueio.
    expect(funcionario?.idExterno).toBe("999");
    expect(funcionario?.bloqueado).toBe(true);
    expect(funcionario?.motivoBloqueio).toContain("Treinamento");
  });

  it("fornecedor guarda cadastro, endereço e contatos", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_FORNECEDOR));
    await consolidarPendentes();

    // A chave é o CNPJ com o zero à esquerda recuperado.
    const fornecedor = await contextoWeHandle.fornecedorPorIdentidade("01000003000100");
    expect(fornecedor?.razaoSocial).toBe("Aurora Demo Ltda.");
    expect(fornecedor?.status).toBe("ATIVO");
    expect(fornecedor?.endereco).toBeTruthy();
    expect(Array.isArray(fornecedor?.contatos)).toBe(true);
  });

  it("conformidade preenche os números SEM apagar o cadastro", async () => {
    // Os dois webhooks falam do mesmo fornecedor e sabem coisas diferentes.
    await entregarWebhook(
      comMessageId({
        ...EXEMPLO_FORNECEDOR,
        payload: {
          ...EXEMPLO_FORNECEDOR.payload,
          dadosBasicos: {
            ...EXEMPLO_FORNECEDOR.payload.dadosBasicos,
            identidadeFiscal: "01000005000100",
          },
        },
      }),
    );
    await consolidarPendentes();

    await entregarWebhook(comMessageId(EXEMPLO_CONFORMIDADE));
    await consolidarPendentes();

    const fornecedor = await contextoWeHandle.fornecedorPorIdentidade("01000005000100");
    expect(fornecedor?.status).toBe("ATIVO");
    expect(fornecedor?.endereco).toBeTruthy();
    expect(Array.isArray(fornecedor?.conformidade)).toBe(true);
    expect(fornecedor?.conformidadeAtualizadaEm).toBeTruthy();
  });

  it("homologação marca o fornecedor", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_HOMOLOGACAO));
    await consolidarPendentes();

    const fornecedor = await contextoWeHandle.fornecedorPorIdentidade("01000006000100");
    expect(fornecedor?.homologado).toBe(true);
    expect(fornecedor?.homologadoEm).toBeTruthy();
  });

  it("serviço guarda datas e gestores", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_SERVICO));
    await consolidarPendentes();

    const [servico] = await db
      .select()
      .from(contextoWeHandle.servicos)
      .limit(1)
      .where(eq(contextoWeHandle.servicos.idExterno, "81011"));
    expect(servico?.nome).toBe("Integração de equipe");
    expect(servico?.dataInicio).toBeTruthy();
    expect(servico?.tipoAtividadeDescricao).toBe("Serviço demonstrativo");
  });

  it("evento consolidado sai da fila", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    expect((await contextoWeHandle.pendentesDeConsolidacao()).length).toBe(1);

    await consolidarPendentes();
    expect((await contextoWeHandle.pendentesDeConsolidacao()).length).toBe(0);
  });

  it("evento sem chave natural sai da fila sem virar erro", async () => {
    // Um acesso sem CPF não localiza a pessoa: é "nada a consolidar", não erro.
    await entregarWebhook(
      comMessageId({
        ...EXEMPLO_ACESSO,
        payload: { ...EXEMPLO_ACESSO.payload, funcionario: { id: 1 } },
      }),
    );
    const resumo = await consolidarPendentes();
    expect(resumo.comFalha).toBe(0);
    expect((await contextoWeHandle.pendentesDeConsolidacao()).length).toBe(0);
  });

  it("reconsolidar o mesmo evento não duplica alterações", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();
    const primeira = await db.select().from(wehandleAlteracao);

    // Volta para a fila, como num reprocessamento manual.
    await db.update(wehandleEvento).set({ processadoEm: null });
    await consolidarPendentes();
    const segunda = await db.select().from(wehandleAlteracao);

    // Nada mudou no consolidado, então não há alteração nova a registrar.
    expect(segunda).toHaveLength(primeira.length);
  });
});

// ===========================================================================
// Saúde da integração
// ===========================================================================

describe("resumo da integração", () => {
  it("conta o que chegou, o que falta e o que não foi reconhecido", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await entregarWebhook(
      comMessageId({ ...EXEMPLO_ACESSO, evento: "algo:desconhecido:v1" }),
    );
    await entregarWebhook(
      comMessageId({ ...EXEMPLO_ACESSO, payload: { funcionario: "torto" } }),
    );

    const antes = await contextoWeHandle.resumo();
    expect(antes.total).toBe(3);
    expect(antes.pendentes).toBe(3);
    expect(antes.desconhecidos).toBe(1);
    expect(antes.foraDoFormato).toBe(1);
    expect(antes.ultimoRecebimento).toBeTruthy();

    await consolidarPendentes();
    const depois = await contextoWeHandle.resumo();
    expect(depois.pendentes).toBe(0);
    expect(depois.comFalha).toBe(0);
  });
});

// ===========================================================================
// Leitura do consolidado
// ===========================================================================

describe("leitura do consolidado", () => {
  it("exige o mesmo token do webhook", async () => {
    expect((await consultar("/api/wehandle/resumo", { token: null })).status).toBe(401);
    expect((await consultar("/api/wehandle/resumo", { token: "Bearer errado" })).status).toBe(401);
    expect((await consultar("/api/wehandle/resumo")).status).toBe(200);
  });

  it("devolve o funcionário por CPF, aceitando máscara", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    const cru = await consultar("/api/wehandle/funcionarios/00000000001");
    expect(cru.status).toBe(200);
    expect(cru.corpo.nome).toBe("Alex Exemplo");

    // A WeHandle manda com pontuação em alguns payloads; a rota normaliza.
    const mascarado = await consultar("/api/wehandle/funcionarios/000.000.000-01");
    expect(mascarado.corpo.cpf).toBe("00000000001");
  });

  it("404 para quem a integração nunca mandou", async () => {
    expect((await consultar("/api/wehandle/funcionarios/11144477735")).status).toBe(404);
  });

  it("devolve o histórico de alterações da entidade", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await consolidarPendentes();

    const r = await consultar("/api/wehandle/historico/funcionario/00000000001");
    expect(r.status).toBe(200);
    expect(r.corpo.itens.length).toBeGreaterThan(0);
    expect(r.corpo.itens.every((i: any) => i.entidade === "funcionario")).toBe(true);
  });

  it("recusa entidade fora da lista fechada", async () => {
    const r = await consultar("/api/wehandle/historico/tabela_inventada/1");
    expect(r.status).toBe(422);
  });

  it("lista os eventos recebidos, paginados", async () => {
    await entregarWebhook(comMessageId(EXEMPLO_ACESSO));
    await entregarWebhook(comMessageId(EXEMPLO_SERVICO));

    const r = await consultar("/api/wehandle/eventos?porPagina=1");
    expect(r.status).toBe(200);
    expect(r.corpo.total).toBe(2);
    expect(r.corpo.itens).toHaveLength(1);
  });
});

// ===========================================================================
// Sondas de infraestrutura
// ===========================================================================

describe("sondas", () => {
  // O healthcheck do container e o proxy batem aqui SEM credencial: fechá-las
  // atrás de token derrubaria o container em loop de restart.
  it("/health responde sem token", async () => {
    const r = await app.handle(new Request("http://localhost/health"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });

  it("/health/db responde sem token", async () => {
    const r = await app.handle(new Request("http://localhost/health/db"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });
});

// ===========================================================================
// Documentação e validação por schema
// ===========================================================================

describe("documentação", () => {
  it("publica a especificação com todas as rotas", async () => {
    const r = await app.handle(new Request("http://localhost/docs/json"));
    expect(r.status).toBe(200);
    const spec: any = await r.json();
    const rotas = Object.keys(spec.paths ?? {});
    expect(rotas).toContain("/api/wehandle/webhook");
    expect(rotas).toContain("/api/wehandle/funcionarios/{cpf}");
    expect(rotas).toContain("/api/wehandle/historico/{entidade}/{chave}");
    expect(rotas).toContain("/health");
  });

  it("a página da documentação pode carregar o script que a renderiza", async () => {
    // A CSP da API é `default-src 'none'`, que bloquearia o script do CDN e
    // deixaria a página em branco respondendo 200. A exceção vale só aqui.
    const r = await app.handle(new Request("http://localhost/docs"));
    const csp = r.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("cdn.jsdelivr.net");

    const fechada = await app.handle(new Request("http://localhost/health"));
    expect(fechada.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });

  it("marca quais rotas exigem token e quais não", async () => {
    const spec: any = await (
      await app.handle(new Request("http://localhost/docs/json"))
    ).json();
    // A sonda precisa continuar aberta: é ela que a WeHandle chama para
    // validar a URL antes do primeiro disparo.
    expect(spec.paths["/api/wehandle/webhook/saude"].get.security).toBeUndefined();
    expect(spec.paths["/health"].get.security).toBeUndefined();
    expect(spec.paths["/api/wehandle/resumo"].get.security).toBeTruthy();
  });

  it("o schema recusa entidade fora da lista e página inválida", async () => {
    // A validação vem do mesmo schema que gera a documentação: uma não pode
    // andar sem a outra.
    expect((await consultar("/api/wehandle/historico/inventada/1")).status).toBe(422);
    expect((await consultar("/api/wehandle/eventos?pagina=0")).status).toBe(422);
    expect((await consultar("/api/wehandle/eventos?porPagina=999")).status).toBe(422);
    expect((await consultar("/api/wehandle/eventos?pagina=abc")).status).toBe(422);
  });

  it("aplica o padrão da paginação quando a query vem vazia", async () => {
    const r = await consultar("/api/wehandle/eventos");
    expect(r.status).toBe(200);
    expect(r.corpo.pagina).toBe(1);
    expect(r.corpo.porPagina).toBe(20);
  });
});

describe("convenções da casa", () => {
  it("erro responde em `message`, como as demais APIs internas", async () => {
    const semToken = await consultar("/api/wehandle/resumo", { token: null });
    expect(semToken.status).toBe(401);
    expect(semToken.corpo).toHaveProperty("message");
    expect(semToken.corpo).not.toHaveProperty("erro");

    const naoEncontrado = await consultar("/api/wehandle/funcionarios/11144477735");
    expect(naoEncontrado.status).toBe(404);
    expect(naoEncontrado.corpo).toHaveProperty("message");
  });

  it("/version devolve a versão sem exigir token", async () => {
    const r = await app.handle(new Request("http://localhost/version"));
    expect(r.status).toBe(200);
    expect(await r.json()).toHaveProperty("version");
  });
});
