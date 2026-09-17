import { db } from "./banco.ts";
import { ContextoWeHandle } from "./wehandle/index.ts";

/** Único ponto do portal que conhece o módulo WeHandle por dentro. */
export const contextoWeHandle = new ContextoWeHandle(db);

type Resumo = { processados: number; comFalha: number; alteracoes: number };

/**
 * Projeta cada evento pendente no consolidado, fora da resposta do webhook: a
 * WeHandle retenta de hora em hora, cinco vezes, então falha de interpretação
 * não pode virar HTTP 500.
 */
async function varrerPendentes(limite = 50): Promise<Resumo> {
  const pendentes = await contextoWeHandle.pendentesDeConsolidacao(limite);

  let processados = 0;
  let comFalha = 0;
  let alteracoes = 0;

  for (const evento of pendentes) {
    try {
      const mudancas = await contextoWeHandle.consolidar(evento);
      processados += 1;
      alteracoes += mudancas.length;
    } catch (erro) {
      // Após três falhas o Contexto deixa de devolver o evento e ele fica no
      // log com o erro, à espera de intervenção manual.
      comFalha += 1;
      const mensagem = descreverErro(erro);
      await contextoWeHandle
        .registrarFalhaDeConsolidacao(evento.id, mensagem)
        .catch(() => undefined);
      console.error(
        "[wehandle] falha ao consolidar",
        evento.messageId,
        evento.evento,
        mensagem,
      );
    }
  }

  return { processados, comFalha, alteracoes };
}

/** O Drizzle embrulha o erro do driver como "Failed query": a causa é o que importa. */
function descreverErro(erro: unknown): string {
  if (!(erro instanceof Error)) return String(erro);
  const causa = erro.cause;
  if (causa instanceof Error) return `${erro.message} | causa: ${causa.message}`;
  if (causa) return `${erro.message} | causa: ${JSON.stringify(causa)}`;
  return erro.message;
}

// Uma varredura por vez no processo: duas em paralelo pegariam o mesmo evento
// pendente e gravariam as alterações em dobro. As chamadas enfileiram em vez de
// compartilhar a varredura em curso, pois quem espera precisa de uma passada
// iniciada depois do seu pedido.
let fila: Promise<unknown> = Promise.resolve();

export function consolidarPendentes(limite = 50): Promise<Resumo> {
  const proxima = fila.then(
    () => varrerPendentes(limite),
    () => varrerPendentes(limite),
  );
  fila = proxima.catch(() => undefined);
  return proxima;
}

/** Dispara a varredura sem esperar por ela. */
export function acordarConsolidacao(): void {
  // Em teste nada consolida sozinho: a varredura é chamada à mão, senão as
  // asserções viram corrida.
  if (process.env.NODE_ENV === "test") return;

  void consolidarPendentes().catch((erro: unknown) => {
    console.error(
      "[wehandle] varredura de consolidação falhou:",
      erro instanceof Error ? erro.message : erro,
    );
  });
}

const INTERVALO_MS = 60_000;

/**
 * Se o processo reiniciar entre o recebimento e a consolidação, o evento
 * continua pendente e é pego no minuto seguinte.
 */
export function iniciarConsolidacaoPeriodica(): () => void {
  if (process.env.NODE_ENV === "test") return () => undefined;

  acordarConsolidacao();
  const timer = setInterval(acordarConsolidacao, INTERVALO_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
