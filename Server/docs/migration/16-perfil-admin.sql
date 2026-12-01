BEGIN;

INSERT INTO public.perfis (nome, descricao)
VALUES ('Admin', 'Perfil com acesso a todas as permissões do sistema.')
ON CONFLICT (nome) DO NOTHING;

INSERT INTO public.perfil_permissao (perfilid, permissaoid)
SELECT perfil.id, permissao.id
FROM public.perfis AS perfil
CROSS JOIN public.permissoes AS permissao
WHERE perfil.nome = 'Admin'
ON CONFLICT (perfilid, permissaoid) DO NOTHING;

COMMIT;
