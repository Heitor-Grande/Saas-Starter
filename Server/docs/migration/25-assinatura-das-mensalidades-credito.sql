BEGIN;

ALTER TABLE mensalidades_credito ADD COLUMN assinatura_id text;

UPDATE mensalidades_credito m
SET assinatura_id = a.assinatura_id
FROM assinaturas_credito a
WHERE a.organizacaoid = m.organizacaoid;

ALTER TABLE mensalidades_credito ALTER COLUMN assinatura_id SET NOT NULL;

CREATE INDEX mensalidades_credito_assinatura_idx
    ON mensalidades_credito (organizacaoid, assinatura_id);

COMMIT;
