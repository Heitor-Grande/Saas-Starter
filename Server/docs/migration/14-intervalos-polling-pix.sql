BEGIN;

ALTER TABLE public.configuracao_global
    ALTER COLUMN polling_pagamento_frontend SET DEFAULT 60,
    ALTER COLUMN polling_pagamento_backend SET DEFAULT 60,
    ADD COLUMN polling_reembolso_backend integer NOT NULL DEFAULT 60;

UPDATE public.configuracao_global SET
    polling_pagamento_frontend = LEAST(1440, GREATEST(1, CEIL(polling_pagamento_frontend / 60.0)::integer)) * 60,
    polling_pagamento_backend = LEAST(1440, GREATEST(1, CEIL(polling_pagamento_backend / 60.0)::integer)) * 60;

ALTER TABLE public.configuracao_global
    ADD CONSTRAINT configuracao_global_polling_frontend_minutos_check CHECK (
        polling_pagamento_frontend BETWEEN 60 AND 86400 AND polling_pagamento_frontend % 60 = 0),
    ADD CONSTRAINT configuracao_global_polling_backend_minutos_check CHECK (
        polling_pagamento_backend BETWEEN 60 AND 86400 AND polling_pagamento_backend % 60 = 0),
    ADD CONSTRAINT configuracao_global_polling_reembolso_minutos_check CHECK (
        polling_reembolso_backend BETWEEN 60 AND 86400 AND polling_reembolso_backend % 60 = 0);

ALTER TABLE public.tentativas_mensalidade_pix
    ADD COLUMN ultima_consulta_pagamento_em timestamptz,
    ADD COLUMN ultima_consulta_reembolso_em timestamptz;

COMMIT;
