BEGIN;

ALTER TABLE public.organizacoes
    ADD COLUMN IF NOT EXISTS opcao_pagamento text NOT NULL DEFAULT 'PIX',
    ADD COLUMN IF NOT EXISTS status_pagamento text NOT NULL DEFAULT 'PAGO',
    ADD COLUMN IF NOT EXISTS primeira_competencia_pix date,
    ADD CONSTRAINT organizacoes_primeira_competencia_pix_check
        CHECK (EXTRACT(DAY FROM primeira_competencia_pix) = 1);

ALTER TABLE public.organizacoes ALTER COLUMN opcao_pagamento SET DEFAULT 'PIX';

WITH implantacao AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS hoje
)
UPDATE public.organizacoes
SET primeira_competencia_pix = (
    date_trunc('month', implantacao.hoje::timestamp)
    + CASE WHEN EXTRACT(DAY FROM implantacao.hoje) > 21
           THEN INTERVAL '1 month' ELSE INTERVAL '0 months' END
)::date
FROM implantacao
WHERE opcao_pagamento = 'PIX' AND primeira_competencia_pix IS NULL;

ALTER TABLE public.configuracao_global
    ADD COLUMN polling_pagamento_frontend integer NOT NULL DEFAULT 5,
    ADD COLUMN polling_pagamento_backend integer NOT NULL DEFAULT 15,
    ADD CONSTRAINT configuracao_global_polling_frontend_check
        CHECK (polling_pagamento_frontend >= 5),
    ADD CONSTRAINT configuracao_global_polling_backend_check
        CHECK (polling_pagamento_backend >= 15);

CREATE TABLE public.mensalidades_pix (
    id uuid PRIMARY KEY,
    organizacaoid integer NOT NULL REFERENCES public.organizacoes(id),
    competencia date NOT NULL CHECK (EXTRACT(DAY FROM competencia) = 1),
    vencimento date NOT NULL CHECK (vencimento = competencia + 20),
    valor numeric(15, 2) NOT NULL CHECK (valor > 0),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    quitado_em timestamptz,
    UNIQUE (organizacaoid, competencia)
);

CREATE INDEX mensalidades_pix_em_aberto_idx
    ON public.mensalidades_pix (vencimento, organizacaoid) WHERE quitado_em IS NULL;

CREATE TABLE public.tentativas_mensalidade_pix (
    id uuid PRIMARY KEY,
    mensalidadeid uuid NOT NULL REFERENCES public.mensalidades_pix(id),
    order_id text UNIQUE,
    chave_idempotencia uuid NOT NULL UNIQUE,
    email_pagador text,
    valor numeric(15, 2) NOT NULL CHECK (valor > 0),
    status text NOT NULL CHECK (status IN (
        'CRIANDO', 'PENDENTE', 'CONFIRMADA', 'CANCELADA', 'EXPIRADA', 'REJEITADA'
    )),
    qr_code text,
    qr_code_base64 text,
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_em timestamptz,
    confirmado_em timestamptz,
    proxima_consulta_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX tentativas_mensalidade_pix_ativa_idx
    ON public.tentativas_mensalidade_pix (mensalidadeid)
    WHERE status IN ('CRIANDO', 'PENDENTE');

CREATE INDEX tentativas_mensalidade_pix_consulta_idx
    ON public.tentativas_mensalidade_pix (proxima_consulta_em)
    WHERE status IN ('CRIANDO', 'PENDENTE');

COMMIT;
