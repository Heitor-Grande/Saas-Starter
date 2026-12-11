BEGIN;

UPDATE configuracao_global
SET intervalo_conciliacao_credito_segundos = 240
WHERE intervalo_conciliacao_credito_segundos > 240;

ALTER TABLE configuracao_global
    DROP CONSTRAINT configuracao_global_intervalo_conciliacao_credito_segundo_check,
    ADD CONSTRAINT configuracao_global_intervalo_conciliacao_credito_check
        CHECK (intervalo_conciliacao_credito_segundos BETWEEN 1 AND 240);

COMMIT;
