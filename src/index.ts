import { env } from "./env.ts";
import { criarApp } from "./app.ts";

criarApp().listen({ hostname: env.SERVER_HOST, port: env.SERVER_PORT });

console.log(
  `[api] Integração WeHandle em http://${env.SERVER_HOST}:${env.SERVER_PORT} (${env.NODE_ENV})`,
);
