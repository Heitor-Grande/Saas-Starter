BEGIN;

CREATE TABLE assinaturas_credito (
    organizacaoid integer PRIMARY KEY REFERENCES organizacoes(id) ON DELETE RESTRICT,
    referencia uuid NOT NULL UNIQUE,
    assinatura_id text UNIQUE,
    valor numeric(12, 2) NOT NULL CHECK (valor > 0),
    status text NOT NULL
);

COMMIT;
