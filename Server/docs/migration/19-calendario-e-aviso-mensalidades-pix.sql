BEGIN;

ALTER TABLE public.mensalidades_pix
    DROP CONSTRAINT mensalidades_pix_check,
    ADD CONSTRAINT mensalidades_pix_vencimento_competencia_check CHECK (
        vencimento >= competencia AND
        vencimento < (competencia + interval '1 month')::date
    ),
    ADD COLUMN proximo_aviso_email_em timestamptz;

ALTER TABLE public.mensalidades_pix
    ALTER COLUMN proximo_aviso_email_em SET DEFAULT CURRENT_TIMESTAMP;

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

COMMIT;
