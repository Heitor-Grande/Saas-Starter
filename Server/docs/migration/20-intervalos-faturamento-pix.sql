ALTER TABLE public.configuracao_global
    ADD COLUMN intervalo_faturamento_pix_segundos integer NOT NULL DEFAULT 60
        CHECK (intervalo_faturamento_pix_segundos BETWEEN 1 AND 2147483),
    ADD COLUMN intervalo_atualizacao_pix_segundos integer NOT NULL DEFAULT 5
        CHECK (intervalo_atualizacao_pix_segundos BETWEEN 1 AND 2147483);
