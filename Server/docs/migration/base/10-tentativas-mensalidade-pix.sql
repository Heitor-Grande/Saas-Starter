CREATE TABLE public.tentativas_mensalidade_pix (
    id uuid PRIMARY KEY,
    mensalidadeid uuid NOT NULL,
    order_id text UNIQUE,
    chave_idempotencia uuid NOT NULL UNIQUE,
    email_pagador text,
    metodo text NOT NULL DEFAULT 'PIX' CHECK (metodo IN ('PIX', 'CREDITO')),
    valor numeric(15, 2) NOT NULL CHECK (valor > 0),
    status text NOT NULL CHECK (status IN (
        'CRIANDO', 'PENDENTE', 'CONFIRMADA', 'CANCELADA', 'EXPIRADA', 'REJEITADA'
    )),
    qr_code text,
    qr_code_base64 text,
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_em timestamptz,
    confirmado_em timestamptz,
    status_reembolso text CHECK (status_reembolso IN ('REEMBOLSADO', 'PARCIAL'))
);

CREATE UNIQUE INDEX tentativas_mensalidade_pix_ativa_idx
    ON public.tentativas_mensalidade_pix (mensalidadeid)
    WHERE status IN ('CRIANDO', 'PENDENTE');
