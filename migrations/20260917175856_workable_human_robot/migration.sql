CREATE TABLE "wehandle_alocacao" (
	"wha_cd_codigo" varchar(64) PRIMARY KEY,
	"whf_cd_cpf" varchar(11) NOT NULL,
	"whs_cd_externo" varchar(64) NOT NULL,
	"wha_fg_alocado" boolean NOT NULL,
	"wha_dt_alocacao" timestamp(3) with time zone,
	"wha_dt_desalocacao" timestamp(3) with time zone,
	"whr_cd_identidade_fiscal" varchar(20),
	"wha_ds_fornecedor_nome" varchar(255),
	"wha_cd_tomador_identidade_fiscal" varchar(20),
	"wha_ds_tomador_nome" varchar(255),
	"wha_dt_criacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"wha_dt_atualizacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whe_cd_codigo" varchar(64),
	"wha_dt_ultimo_evento" timestamp(3) with time zone
);
--> statement-breakpoint
CREATE TABLE "wehandle_alteracao" (
	"wht_cd_codigo" varchar(64) PRIMARY KEY,
	"whe_cd_codigo" varchar(64) NOT NULL,
	"wht_ds_entidade" varchar(40) NOT NULL,
	"wht_cd_chave" varchar(64) NOT NULL,
	"wht_ds_campo" varchar(120) NOT NULL,
	"wht_ds_de" text,
	"wht_ds_para" text,
	"wht_fg_novo_registro" boolean DEFAULT false NOT NULL,
	"wht_dt_ocorrido" timestamp(3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wehandle_evento" (
	"whe_cd_codigo" varchar(64) PRIMARY KEY,
	"whe_cd_mensagem" varchar(120) NOT NULL,
	"whe_ds_evento" varchar(120) NOT NULL,
	"whe_ds_evento_origem" varchar(120),
	"whe_cd_empresa" varchar(64),
	"whe_dt_evento" timestamp(3) with time zone,
	"whe_dt_recebido" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whe_fg_conhecido" boolean DEFAULT false NOT NULL,
	"whe_fg_payload_valido" boolean DEFAULT false NOT NULL,
	"whe_ds_problema_formato" varchar(1000),
	"whe_ds_corpo" jsonb NOT NULL,
	"whe_dt_processado" timestamp(3) with time zone,
	"whe_ds_erro_processamento" varchar(1000),
	"whe_nr_tentativas" integer DEFAULT 0 NOT NULL,
	"whe_ds_ip_origem" varchar(45)
);
--> statement-breakpoint
CREATE TABLE "wehandle_fornecedor" (
	"whr_cd_identidade_fiscal" varchar(20) PRIMARY KEY,
	"whr_ds_tipo_identidade" varchar(40),
	"whr_cd_externo" varchar(64),
	"whr_ds_razao_social" varchar(255),
	"whr_ds_nome_fantasia" varchar(255),
	"whr_ds_status" varchar(40),
	"whr_cd_categoria" varchar(64),
	"whr_ds_categoria_nome" varchar(255),
	"whr_ds_endereco" jsonb,
	"whr_ds_contatos" jsonb,
	"whr_ds_conformidade" jsonb,
	"whr_dt_conformidade" timestamp(3) with time zone,
	"whr_fg_homologado" boolean,
	"whr_dt_homologacao" timestamp(3) with time zone,
	"whr_dt_criacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whr_dt_atualizacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whe_cd_codigo" varchar(64),
	"whr_dt_ultimo_evento" timestamp(3) with time zone
);
--> statement-breakpoint
CREATE TABLE "wehandle_funcionario" (
	"whf_cd_cpf" varchar(11) PRIMARY KEY,
	"whf_cd_externo" varchar(64),
	"whf_ds_nome" varchar(255),
	"whf_fg_bloqueado" boolean,
	"whf_ds_motivo_bloqueio" text,
	"whf_cd_unidade" varchar(64),
	"whf_ds_unidade_nome" varchar(255),
	"whf_cd_unidade_identidade_fiscal" varchar(20),
	"whf_dt_criacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whf_dt_atualizacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whe_cd_codigo" varchar(64),
	"whf_dt_ultimo_evento" timestamp(3) with time zone
);
--> statement-breakpoint
CREATE TABLE "wehandle_servico" (
	"whs_cd_externo" varchar(64) PRIMARY KEY,
	"whs_ds_nome" varchar(255),
	"whs_dt_inicio" timestamp(3) with time zone,
	"whs_dt_previsao_termino" timestamp(3) with time zone,
	"whs_cd_tipo_atividade" varchar(64),
	"whs_ds_tipo_atividade" varchar(255),
	"whs_cd_unidade_identidade_fiscal" varchar(20),
	"whs_ds_unidade_nome" varchar(255),
	"whs_ds_gestores" jsonb,
	"whs_dt_criacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whs_dt_atualizacao" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"whe_cd_codigo" varchar(64),
	"whs_dt_ultimo_evento" timestamp(3) with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wehandle_alocacao_par_unique" ON "wehandle_alocacao" ("whf_cd_cpf","whs_cd_externo");--> statement-breakpoint
CREATE INDEX "idx_wehandle_alocacao_servico" ON "wehandle_alocacao" ("whs_cd_externo");--> statement-breakpoint
CREATE INDEX "idx_wehandle_alocacao_alocado" ON "wehandle_alocacao" ("wha_fg_alocado");--> statement-breakpoint
CREATE INDEX "idx_wehandle_alteracao_entidade" ON "wehandle_alteracao" ("wht_ds_entidade","wht_cd_chave");--> statement-breakpoint
CREATE INDEX "idx_wehandle_alteracao_evento" ON "wehandle_alteracao" ("whe_cd_codigo");--> statement-breakpoint
CREATE INDEX "idx_wehandle_alteracao_ocorrido" ON "wehandle_alteracao" ("wht_dt_ocorrido");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wehandle_evento_mensagem_unique" ON "wehandle_evento" ("whe_cd_mensagem");--> statement-breakpoint
CREATE INDEX "idx_wehandle_evento_evento" ON "wehandle_evento" ("whe_ds_evento");--> statement-breakpoint
CREATE INDEX "idx_wehandle_evento_recebido" ON "wehandle_evento" ("whe_dt_recebido");--> statement-breakpoint
CREATE INDEX "idx_wehandle_evento_pendentes" ON "wehandle_evento" ("whe_dt_recebido") WHERE "whe_dt_processado" is null;--> statement-breakpoint
CREATE INDEX "idx_wehandle_fornecedor_status" ON "wehandle_fornecedor" ("whr_ds_status");--> statement-breakpoint
CREATE INDEX "idx_wehandle_fornecedor_atualizacao" ON "wehandle_fornecedor" ("whr_dt_atualizacao");--> statement-breakpoint
CREATE INDEX "idx_wehandle_funcionario_bloqueado" ON "wehandle_funcionario" ("whf_fg_bloqueado");--> statement-breakpoint
CREATE INDEX "idx_wehandle_funcionario_atualizacao" ON "wehandle_funcionario" ("whf_dt_atualizacao");--> statement-breakpoint
CREATE INDEX "idx_wehandle_servico_atualizacao" ON "wehandle_servico" ("whs_dt_atualizacao");