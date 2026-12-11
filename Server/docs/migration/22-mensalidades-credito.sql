BEGIN;

CREATE TABLE mensalidades_credito (
    id text PRIMARY KEY,
    organizacaoid integer NOT NULL REFERENCES assinaturas_credito(organizacaoid) ON DELETE RESTRICT,
    vencimento date NOT NULL,
    valor numeric(12, 2) NOT NULL CHECK (valor > 0),
    recusada boolean NOT NULL,
    quitado_em timestamptz,
    atualizado_em timestamptz NOT NULL
);

CREATE INDEX mensalidades_credito_organizacao_idx
    ON mensalidades_credito (organizacaoid, vencimento DESC);

COMMIT;
