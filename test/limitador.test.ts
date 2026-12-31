import { describe, expect, it } from "bun:test";

import { ipDoCliente, Limitador } from "../src/seguranca.ts";

describe("Limitador", () => {
  it("deixa passar até o teto e recusa a partir dele", () => {
    const limitador = new Limitador(3, 60_000);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("a")).toBe(false);
  });

  it("conta por chave, não no total", () => {
    const limitador = new Limitador(2, 60_000);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("b")).toBe(true);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("b")).toBe(true);
    expect(limitador.permite("a")).toBe(false);
    expect(limitador.permite("b")).toBe(false);
  });

  it("libera de novo quando a janela passa", async () => {
    const limitador = new Limitador(1, 40);
    expect(limitador.permite("a")).toBe(true);
    expect(limitador.permite("a")).toBe(false);
    await Bun.sleep(60);
    expect(limitador.permite("a")).toBe(true);
  });

  it("recusar não acumula batida: senão o bloqueio se perpetuaria", async () => {
    const limitador = new Limitador(1, 60);
    expect(limitador.permite("a")).toBe(true);
    // Se cada recusa registrasse uma batida, a janela nunca esvaziaria.
    for (let i = 0; i < 20; i += 1) limitador.permite("a");
    await Bun.sleep(80);
    expect(limitador.permite("a")).toBe(true);
  });

  it("limpar descarta chaves sem batida recente", async () => {
    const limitador = new Limitador(1, 30);
    limitador.permite("efemera");
    await Bun.sleep(50);
    limitador.limpar();
    // Só observável pelo comportamento: o orçamento da chave volta cheio.
    expect(limitador.permite("efemera")).toBe(true);
  });
});

describe("ipDoCliente", () => {
  const requisicao = (cabecalhos: Record<string, string>) =>
    new Request("http://localhost/", { headers: cabecalhos });

  it("sem TRUST_PROXY, ignora X-Forwarded-For e usa o socket", () => {
    // TRUST_PROXY é false no ambiente de teste: confiar no cabeçalho sem proxy
    // deixa o cliente escolher a própria chave de rate-limit.
    const ip = ipDoCliente(
      requisicao({ "x-forwarded-for": "1.2.3.4" }),
      "10.0.0.9",
    );
    expect(ip).toBe("10.0.0.9");
  });

  it("nunca confia em X-Real-IP: ele passa intacto por trás do proxy", () => {
    // O Caddy reescreve o X-Forwarded-For com o endereço real do socket, mas
    // repassa o X-Real-IP que o cliente mandou.
    const ip = ipDoCliente(requisicao({ "x-real-ip": "6.6.6.6" }), "10.0.0.9");
    expect(ip).toBe("10.0.0.9");
  });

  it("sem socket e sem proxy confiável, devolve um marcador em vez de vazio", () => {
    // String vazia viraria uma chave única compartilhada por todos os clientes.
    expect(ipDoCliente(requisicao({}), undefined)).toBe("desconhecido");
  });
});
