CREATE TABLE public.configuracao_global (
    id int4 DEFAULT 1 NOT NULL,
    nome_aplicacao varchar(100) DEFAULT 'SaaS Starter'::character varying NOT NULL,
    email_suporte varchar(255) NULL,
    smtp_servidor varchar(255) NULL,
    smtp_porta int4 NULL,
    smtp_usuario varchar(255) NULL,
    smtp_senha varchar(255) NULL,
    smtp_remetente_nome varchar(100) NULL,
    smtp_remetente_email varchar(255) NULL,
    criado_em timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    atualizado_em timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
    atualizadoporusuarioid int4 NULL,
    intervalo_faturamento_pix_segundos integer NOT NULL DEFAULT 60
        CHECK (intervalo_faturamento_pix_segundos BETWEEN 1 AND 2147483),
    intervalo_atualizacao_pix_segundos integer NOT NULL DEFAULT 5
        CHECK (intervalo_atualizacao_pix_segundos BETWEEN 1 AND 2147483),
    intervalo_conciliacao_credito_segundos integer NOT NULL DEFAULT 60,
    CONSTRAINT configuracao_global_intervalo_conciliacao_credito_check
        CHECK (intervalo_conciliacao_credito_segundos BETWEEN 1 AND 240),
    CONSTRAINT configuracao_global_id_check CHECK ((id = 1)),
    CONSTRAINT configuracao_global_pkey PRIMARY KEY (id)
);

INSERT INTO public.configuracao_global (id) VALUES (1);
