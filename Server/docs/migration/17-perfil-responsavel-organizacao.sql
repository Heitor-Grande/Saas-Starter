BEGIN;

-- Serializa o ajuste da sequência com os INSERTs em perfis.
LOCK TABLE public.perfis IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
    permissoes_requeridas CONSTANT text[] := ARRAY[
        'AdminPagamentos',
        'CriarUsuarios',
        'VisualizarUsuarios',
        'atualizarOrganização',
        'VisualizarOrganização'
    ];
    permissoes_faltantes text[];
    sequencia_perfis regclass := pg_get_serial_sequence('public.perfis', 'id')::regclass;
BEGIN
    SELECT array_agg(requerida.nome ORDER BY requerida.nome)
    INTO permissoes_faltantes
    FROM unnest(permissoes_requeridas) AS requerida(nome)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.permissoes WHERE nome = requerida.nome
    );

    IF permissoes_faltantes IS NOT NULL THEN
        RAISE EXCEPTION 'Permissões obrigatórias ausentes: %',
            array_to_string(permissoes_faltantes, ', ');
    END IF;

    INSERT INTO public.perfis (id, nome, descricao)
    VALUES (10, 'Responsável pela organização', 'Gerencia a organização, seus usuários e pagamentos Pix.')
    ON CONFLICT (id) DO NOTHING;

    IF NOT EXISTS (
        SELECT 1 FROM public.perfis WHERE id = 10 AND nome = 'Responsável pela organização'
    ) THEN
        RAISE EXCEPTION 'O ID 10 já pertence a outro perfil.';
    END IF;

    INSERT INTO public.perfil_permissao (perfilid, permissaoid)
    SELECT 10, id
    FROM public.permissoes
    WHERE nome = ANY (permissoes_requeridas)
    ON CONFLICT (perfilid, permissaoid) DO NOTHING;

    PERFORM setval(sequencia_perfis, GREATEST(
        pg_sequence_last_value(sequencia_perfis),
        (SELECT MAX(id) FROM public.perfis)
    ));
END;
$$;

COMMIT;
