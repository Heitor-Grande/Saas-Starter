CREATE TABLE public.perfil_permissao (
    perfilid INTEGER NOT NULL,
    permissaoid INTEGER NOT NULL,
    criadoporusuarioid INTEGER,
    datacriacao TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT perfil_permissao_primary_key PRIMARY KEY (perfilid, permissaoid)
);

INSERT INTO public.perfil_permissao (perfilid, permissaoid)
SELECT 5, id FROM public.permissoes;

INSERT INTO public.perfil_permissao (perfilid, permissaoid)
SELECT 10, id FROM public.permissoes
WHERE nome IN (
    'AdminPagamentos',
    'CriarUsuarios',
    'VisualizarUsuarios',
    'atualizarOrganização',
    'VisualizarOrganização'
);
