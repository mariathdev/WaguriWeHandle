<h1 align="center">
  <img src="docs/images/banner.svg" width="100%" alt="Waguri WeHandle">
</h1>

<p align="center"><strong>Uma demonstração local de como eventos viram um histórico de acesso.</strong></p>

<p align="center">
  <a href="#demonstração">Demonstração</a> ·
  <a href="#eventos">Eventos</a> ·
  <a href="#testes">Testes</a> ·
  <a href="#arquitetura">Arquitetura</a>
</p>

Uma pessoa termina o treinamento e recebe autorização de entrada. O histórico mostra quando o acesso mudou e por que o bloqueio anterior deixou de valer. Um evento repetido não cria outra mudança.

[![Desbloqueio e remoção do motivo anterior com dados simulados](docs/screenshots/example.png)](docs/screenshots/example.png)

<details>
<summary>Uma integração sem dados reais</summary>

Confira os campos aceitos nos eventos simulados e como o serviço reage ao volume de chamadas.

[Contrato dos eventos](src/wehandle/contrato.test.ts) · [Controle de chamadas](test/limitador.test.ts)

</details>

## Demonstração

```sh
git clone https://github.com/mariathdev/WaguriWeHandle.git
cd WaguriWeHandle
```

Abra [docs/demo.html](docs/demo.html) no navegador para comparar os três cenários e baixar os exemplos em JSON. Essa página funciona sem banco, conta ou conexão com a WeHandle.

[Ver no celular](docs/screenshots/mobile.png) · [Consultar os seis eventos sintéticos](src/wehandle/exemplos.ts)

## Eventos

| Cenário | O que observar |
| --- | --- |
| Acesso | O histórico registra o bloqueio e o motivo. |
| Serviço | Datas e unidade identificam o projeto de exemplo. |
| Alocação | O vínculo conecta funcionário, fornecedor e serviço. |
| Fornecedor | Alterações de cadastro preservam os campos anteriores. |
| Conformidade | A leitura normaliza a chave acentuada do grupo de segurança. |
| Homologação | O evento registra uma aprovação fictícia. |

Nomes, contatos, documentos, identificadores e datas foram criados para os testes. A demonstração preserva formatos de eventos para exercitar o código. Use apenas os dados de exemplo.

## Testes

Com Bun 1.4.2, Bash e Docker, execute na raiz do projeto.

```sh
bun install --frozen-lockfile
bun run check-types
bash demo.sh
```

O script inicia um PostgreSQL 17 temporário em uma porta local aleatória, aplica as migrações e executa os testes. O token é gerado na própria execução. A suíte apaga as tabelas de teste entre cenários e o script remove o contêiner ao sair. Não use um banco compartilhado.

## Arquitetura

[O receptor](src/wehandle/rotas.ts) valida o envelope. [A projeção](src/wehandle/projecao.ts) extrai os campos de cada evento e [o contexto](src/wehandle/contexto.ts) compara os valores com o estado anterior. Os [testes de integração](test/wehandle.test.ts) enviam requisições em memória.

Este projeto independente usa o nome WeHandle para identificar o formato demonstrado. Não inclui credenciais, endereços de clientes ou instruções de implantação de uma instalação específica.

<p align="center"><a href="https://waguri.dev/"><img src="docs/brand/waguri-mark.svg" alt="" width="17" height="19"></a> &nbsp;<sub>Desenvolvido por <a href="https://waguri.dev/">Waguri.dev</a></sub></p>
