BEGIN;

ALTER TABLE mensalidades_credito ADD COLUMN transferida_pix_id uuid
  REFERENCES mensalidades_pix(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX mensalidades_credito_transferida_pix_idx
  ON mensalidades_credito (transferida_pix_id) WHERE transferida_pix_id IS NOT NULL;

ALTER TABLE tentativas_mensalidade_pix ADD COLUMN metodo text NOT NULL DEFAULT 'PIX'
  CHECK (metodo IN ('PIX', 'CREDITO'));

ALTER TABLE organizacoes ADD COLUMN inicio_credito_em date,
  ADD COLUMN dia_vencimento_pix integer CHECK (dia_vencimento_pix BETWEEN 1 AND 31),
  ADD COLUMN trocando_pagamento_para text CHECK (trocando_pagamento_para IN ('PIX', 'CREDITO'));

COMMIT;
