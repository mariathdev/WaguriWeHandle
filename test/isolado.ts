/** Os testes apagam os dados das tabelas. Aceite apenas o banco descartável local. */
export function bancoIsolado() {
  const valor = process.env.TEST_DATABASE_URL;
  if (!valor) throw new Error("Execute bash demo.sh para criar um banco temporário.");
  const url = new URL(valor);
  if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
      url.pathname !== "/waguri_test" || !url.port || url.search !== "?sslmode=disable") {
    throw new Error("Use o banco isolado de demo.sh.");
  }
  return valor;
}
