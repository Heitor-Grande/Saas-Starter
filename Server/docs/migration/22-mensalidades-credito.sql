CREATE TABLE public.mensalidades_credito (
    id text PRIMARY KEY,
    organizacaoid integer NOT NULL,
    assinatura_id text NOT NULL,
    transferida_pix_id uuid,
    vencimento date NOT NULL,
    valor numeric(12, 2) NOT NULL CHECK (valor > 0),
    recusada boolean NOT NULL,
    quitado_em timestamptz,
    atualizado_em timestamptz NOT NULL
);

CREATE INDEX mensalidades_credito_organizacao_idx
    ON public.mensalidades_credito (organizacaoid, vencimento DESC);

CREATE INDEX mensalidades_credito_assinatura_idx
    ON public.mensalidades_credito (organizacaoid, assinatura_id);

CREATE UNIQUE INDEX mensalidades_credito_transferida_pix_idx
    ON public.mensalidades_credito (transferida_pix_id) WHERE transferida_pix_id IS NOT NULL;
