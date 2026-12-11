BEGIN;

ALTER TABLE configuracao_global
    ADD COLUMN intervalo_conciliacao_credito_segundos integer NOT NULL DEFAULT 60
    CHECK (intervalo_conciliacao_credito_segundos BETWEEN 1 AND 2147483);

COMMIT;
