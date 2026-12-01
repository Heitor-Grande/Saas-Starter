BEGIN;

ALTER TABLE public.tentativas_mensalidade_pix
    ADD COLUMN status_reembolso text
        CHECK (status_reembolso IN ('REEMBOLSADO', 'PARCIAL')),
    ADD COLUMN proxima_consulta_reembolso_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX tentativas_pix_reembolso_consulta_idx
    ON public.tentativas_mensalidade_pix (proxima_consulta_reembolso_em, id)
    WHERE status = 'CONFIRMADA' AND order_id IS NOT NULL
      AND status_reembolso IS DISTINCT FROM 'REEMBOLSADO';

COMMIT;
