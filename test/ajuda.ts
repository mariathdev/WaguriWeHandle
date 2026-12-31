import {
  db,
  wehandleAlocacao,
  wehandleAlteracao,
  wehandleEvento,
  wehandleFornecedor,
  wehandleFuncionario,
  wehandleServico,
} from "../src/banco.ts";

import { criarApp } from "../src/app.ts";

export const app = criarApp();

/** O cabeçalho que a WeHandle manda, com o segredo configurado nos testes. */
export const TOKEN_WEHANDLE = `Bearer ${process.env.WEHANDLE_WEBHOOK_SECRET}`;

/** A alteração sai antes do evento, porque ela o referencia. */
export async function limparBanco(): Promise<void> {
  await db.delete(wehandleAlteracao);
  await db.delete(wehandleEvento);
  await db.delete(wehandleFuncionario);
  await db.delete(wehandleFornecedor);
  await db.delete(wehandleServico);
  await db.delete(wehandleAlocacao);
}

/** Entrega um webhook, como a plataforma faria. */
export async function entregarWebhook(
  corpo: unknown,
  opcoes: { token?: string | null } = {},
) {
  const cabecalhos: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  const token = opcoes.token === undefined ? TOKEN_WEHANDLE : opcoes.token;
  if (token !== null) cabecalhos["authorization"] = token;

  const resposta = await app.handle(
    new Request("http://localhost/api/wehandle/webhook", {
      method: "POST",
      headers: cabecalhos,
      // Serializado aqui porque alguns testes mandam texto que não é JSON.
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    }),
  );

  const texto = await resposta.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = texto;
  }
  return { status: resposta.status, corpo: dados as any };
}

/** Uma leitura autenticada do consolidado. */
export async function consultar(
  caminho: string,
  opcoes: { token?: string | null } = {},
) {
  const cabecalhos: Record<string, string> = { accept: "application/json" };
  const token = opcoes.token === undefined ? TOKEN_WEHANDLE : opcoes.token;
  if (token !== null) cabecalhos["authorization"] = token;

  const resposta = await app.handle(
    new Request(`http://localhost${caminho}`, { headers: cabecalhos }),
  );
  const texto = await resposta.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = texto;
  }
  return { status: resposta.status, corpo: dados as any };
}
