BEGIN;

DROP INDEX public.tentativas_mensalidade_pix_consulta_idx;
DROP INDEX public.tentativas_pix_reembolso_consulta_idx;

ALTER TABLE public.tentativas_mensalidade_pix
    DROP COLUMN proxima_consulta_em,
    DROP COLUMN ultima_consulta_pagamento_em,
    DROP COLUMN proxima_consulta_reembolso_em,
    DROP COLUMN ultima_consulta_reembolso_em;

ALTER TABLE public.configuracao_global
    DROP COLUMN polling_pagamento_frontend,
    DROP COLUMN polling_pagamento_backend,
    DROP COLUMN polling_reembolso_backend;

ALTER TABLE public.log
    ALTER COLUMN feitoporusuarioid DROP NOT NULL;

COMMIT;
