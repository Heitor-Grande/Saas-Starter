ALTER TABLE public.planos
    ADD CONSTRAINT planos_valor_positivo_check CHECK (valor > 0);
