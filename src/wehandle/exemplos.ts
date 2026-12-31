/** Dados sintéticos. Os documentos são identificadores de teste, sem valor fiscal. */

export const EXEMPLO_ACESSO = {
  "dataEvento": "2025-02-01T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000001",
  "evento": "funcionario:acesso:bloqueio:atualizado:v1",
  "eventoOrigem": "acessoStatusUsuarioCriado",
  "idEmpresa": 81003,
  "payload": {
    "funcionario": {
      "id": 81003,
      "cpf": "00000000001",
      "nome": "Alex Exemplo"
    },
    "unidade": {
      "id": 81003,
      "nome": "Operações",
      "cnpj": "01000002000100"
    },
    "bloqueado": true,
    "motivoBloqueio": "Treinamento pendente"
  }
} as const;

export const EXEMPLO_SERVICO = {
  "dataEvento": "2025-02-02T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000002",
  "evento": "servico:atualizado:v1",
  "eventoOrigem": "criarServico",
  "payload": {
    "projeto": {
      "id": "81011",
      "nome": "Integração de equipe",
      "dataInicio": "2025-02-14T12:00:00.000Z",
      "dataPrevistaTermino": "2025-02-15T12:00:00.000Z",
      "unidade": {
        "identidadeFiscal": "1000003000100",
        "tipoIdentidade": "CNPJ",
        "nome": "Aurora Demo"
      },
      "tipoAtividade": {
        "id": "1",
        "descricao": "Serviço demonstrativo"
      },
      "gestores": [
        {
          "id": "81018",
          "nome": "Lia Exemplo",
          "email": "contato20@example.invalid"
        }
      ]
    }
  }
} as const;

export const EXEMPLO_ALOCACAO = {
  "dataEvento": "2025-02-03T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000003",
  "evento": "funcionario:alocado:v1",
  "eventoOrigem": "alocacaoFuncionario",
  "payload": {
    "data": "2025-02-10T12:00:00.000Z",
    "funcionario": {
      "id": "81011",
      "cpf": "00000000004"
    },
    "servico": {
      "id": "81022",
      "nome": "Treinamento de entrada",
      "fornecedor": {
        "identidadeFiscal": "1000003000100",
        "tipoIdentidade": "CNPJ",
        "nome": "Aurora Demo"
      },
      "tomador": {
        "identidadeFiscal": "1000003000100",
        "tipoIdentidade": "CNPJ",
        "nome": "Unidade Aurora"
      }
    }
  }
} as const;

export const EXEMPLO_FORNECEDOR = {
  "dataEvento": "2025-02-04T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000004",
  "evento": "fornecedores:atualizado:v1",
  "eventoOrigem": "atualizarUnidade",
  "idEmpresa": 1,
  "payload": {
    "dadosBasicos": {
      "id": 81027,
      "razaoSocial": "Aurora Demo Ltda.",
      "nomeFantasia": "Aurora Demo",
      "identidadeFiscal": "1000003000100",
      "tipoIdentidade": "CNPJ",
      "status": "ATIVO",
      "categoria": {
        "id": "1",
        "nome": "Operações"
      },
      "criadoEm": "2025-02-06T12:00:00.000Z",
      "atualizadoEm": "2025-02-07T12:00:00.000Z"
    },
    "endereco": {
      "pais": {
        "id": "1",
        "nome": "País de Exemplo",
        "bacen": "0000"
      },
      "estado": {
        "id": "24",
        "nome": "Estado de Exemplo",
        "ibge": "0000000"
      },
      "cidade": {
        "id": "81036",
        "nome": "Cidade de Exemplo",
        "ibge": "0000000"
      },
      "bairro": "Centro fictício",
      "logradouro": "Rua de Exemplo",
      "numero": "00",
      "cep": "00000000"
    },
    "contatos": [
      {
        "pais": {
          "id": "1",
          "nome": "País de Exemplo",
          "bacen": "0000"
        },
        "email": "contato44@example.invalid",
        "categoria": {
          "id": "2",
          "nome": "Atendimento"
        },
        "principal": true
      }
    ]
  }
} as const;

export const EXEMPLO_CONFORMIDADE = {
  "dataEvento": "2025-02-05T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000005",
  "evento": "conformidade-aderencia:atualizado:v1",
  "evento_origem": "",
  "idEmpresa": 1,
  "payload": [
    {
      "fornecedor": {
        "idFornecedor": 81047,
        "cnpj": "01.000.005/0001-00",
        "razaoSocial": "Horizonte Demo Ltda."
      },
      "servicos": [
        {
          "idServico": 81050,
          "servicoDestino": null,
          "tipoServico": "Outros",
          "nomeServico": "Treinamento",
          "documentos": {
            "geral": [
              {
                "risco": "Sem risco",
                "aderente": 2,
                "naoAderente": 1,
                "conforme": 2,
                "naoConforme": 1,
                "total": 3
              }
            ],
            "saude": [
              {
                "risco": "Sem risco",
                "aderente": 2,
                "naoAderente": 1,
                "conforme": 2,
                "naoConforme": 1,
                "total": 3
              }
            ],
            "segurança": [
              {
                "risco": "Sem risco",
                "aderente": 2,
                "naoAderente": 1,
                "conforme": 7,
                "naoConforme": 1,
                "total": 8
              }
            ],
            "trabalhista": [
              {
                "risco": "Sem risco",
                "aderente": 2,
                "naoAderente": 1,
                "conforme": 2,
                "naoConforme": 1,
                "total": 3
              }
            ]
          }
        }
      ]
    }
  ]
} as const;

export const EXEMPLO_HOMOLOGACAO = {
  "dataEvento": "2025-02-06T12:00:00.000Z",
  "messageId": "00000000-0000-4000-8000-000000000006",
  "eventoOrigem": "fornecedorHomologado",
  "evento": "homologacao:fornecedor-homologado:v1",
  "idEmpresa": 1,
  "payload": {
    "id": "70",
    "descricao": "Serviço demonstrativo",
    "numeroRequisicao": "DEMO-01",
    "categoria": {
      "id": 13,
      "nome": "Treinamento",
      "status": "ATIVO"
    },
    "solicitante": {
      "id": "70",
      "nome": "Rui Exemplo"
    },
    "aprovadores": [
      {
        "id": 81058,
        "nome": "Rui Exemplo",
        "email": "contato59@example.invalid"
      }
    ],
    "fornecedor": {
      "id": 81060,
      "razaoSocial": "Oficina Demo Ltda.",
      "identidadeFiscal": "1000006000100",
      "tipoIdentidade": "CNPJ"
    }
  }
} as const;

export const EXEMPLOS = [
  EXEMPLO_ACESSO,
  EXEMPLO_SERVICO,
  EXEMPLO_ALOCACAO,
  EXEMPLO_FORNECEDOR,
  EXEMPLO_CONFORMIDADE,
  EXEMPLO_HOMOLOGACAO,
] as const;
