<h1 align="center">
  <img src="docs/images/banner.svg" width="100%" alt="Waguri WeHandle">
</h1>

<p align="center"><strong>Veja como os eventos da WeHandle formam um histórico de acesso em uma demonstração local.</strong></p>

<p align="center">
  <a href="#demonstração">Demonstração</a> ·
  <a href="#eventos">Eventos</a> ·
  <a href="#testes">Testes</a> ·
  <a href="#arquitetura">Arquitetura</a>
</p>

Depois de concluir o treinamento, uma pessoa recebe autorização para entrar. O histórico mostra quando o acesso mudou e por que o bloqueio deixou de valer. Se o mesmo evento chegar de novo, o histórico permanece igual.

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

Abra [docs/demo.html](docs/demo.html) no navegador para comparar três cenários e baixar os exemplos em JSON. A página funciona sem banco de dados, conta ou conexão com a WeHandle.

[Ver no celular](docs/screenshots/mobile.png) · [Consultar os seis eventos de exemplo](src/wehandle/exemplos.ts)

## Eventos

| Cenário | O que observar |
| --- | --- |
| Acesso | O histórico registra o bloqueio e o motivo. |
| Serviço | Datas e unidade identificam o projeto de exemplo. |
| Alocação | O vínculo conecta funcionário, fornecedor e serviço. |
| Fornecedor | Alterações de cadastro preservam os campos anteriores. |
| Conformidade | A leitura normaliza a chave acentuada do grupo de segurança. |
| Homologação | O evento registra uma aprovação fictícia. |

Todos os dados dos testes são fictícios, inclusive nomes, contatos, documentos, identificadores e datas. Os exemplos preservam o formato dos eventos. Use apenas esses dados na demonstração.

## Testes

Instale o Bun 1.4.2, o Bash e o Docker. Na raiz do projeto, execute os comandos abaixo.

```sh
bun install --frozen-lockfile
bun run check-types
bash demo.sh
```

O script inicia uma instância temporária do PostgreSQL 17 em uma porta local aleatória, gera um token, aplica as migrações e executa os testes. A suíte apaga as tabelas de teste entre os cenários. Ao terminar, o script remove o contêiner. **Não use um banco compartilhado.**

## Arquitetura

[O receptor](src/wehandle/rotas.ts) valida o envelope. [A projeção](src/wehandle/projecao.ts) extrai os campos de cada evento e [o contexto](src/wehandle/contexto.ts) compara os valores com o estado anterior. Os [testes de integração](test/wehandle.test.ts) enviam requisições em memória.

Este projeto independente usa o nome WeHandle para identificar o formato demonstrado. Não inclui credenciais, endereços de clientes ou instruções de implantação de uma instalação específica.

<p align="center"><a href="https://waguri.dev/"><img src="docs/brand/waguri-mark.svg" alt="" width="17" height="19"></a> &nbsp;<sub>Desenvolvido por <a href="https://waguri.dev/">Waguri.dev</a></sub></p>
