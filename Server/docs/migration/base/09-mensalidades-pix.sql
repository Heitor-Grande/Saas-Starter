CREATE TABLE public.mensalidades_pix (
    id uuid PRIMARY KEY,
    organizacaoid integer NOT NULL,
    competencia date NOT NULL CHECK (EXTRACT(DAY FROM competencia) = 1),
    vencimento date NOT NULL,
    valor numeric(15, 2) NOT NULL CHECK (valor > 0),
    criado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    quitado_em timestamptz,
    proximo_aviso_email_em timestamptz DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT mensalidades_pix_vencimento_competencia_check CHECK (
        vencimento >= competencia AND
        vencimento < (competencia + interval '1 month')::date
    ),
    UNIQUE (organizacaoid, competencia)
);

CREATE INDEX mensalidades_pix_em_aberto_idx
    ON public.mensalidades_pix (vencimento, organizacaoid) WHERE quitado_em IS NULL;

CREATE INDEX mensalidades_pix_aviso_email_idx
    ON public.mensalidades_pix (proximo_aviso_email_em)
    WHERE proximo_aviso_email_em IS NOT NULL AND quitado_em IS NULL;

CREATE FUNCTION public.vencimento_mensalidade_pix(competencia date, cadastro date)
RETURNS date
LANGUAGE sql IMMUTABLE STRICT
AS $$
    SELECT LEAST(
        competencia + (EXTRACT(DAY FROM cadastro)::integer - 1),
        (competencia + interval '1 month')::date - 1
    );
$$;
