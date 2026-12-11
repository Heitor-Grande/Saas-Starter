ALTER TABLE public.planos
    ADD CONSTRAINT planos_criadoporusuarioid_foreign
    FOREIGN KEY (criadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD CONSTRAINT planos_atualizadoporusuarioid_foreign
    FOREIGN KEY (atualizadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL;

ALTER TABLE public.perfis
    ADD CONSTRAINT perfis_criadoporusuarioid_foreign
    FOREIGN KEY (criadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD CONSTRAINT perfis_atualizadoporusuarioid_foreign
    FOREIGN KEY (atualizadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL;

ALTER TABLE public.permissoes
    ADD CONSTRAINT permissoes_criadoporusuarioid_foreign
    FOREIGN KEY (criadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD CONSTRAINT permissoes_atualizadoporusuarioid_foreign
    FOREIGN KEY (atualizadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL;

ALTER TABLE public.organizacoes
    ADD CONSTRAINT organizacoes_planoid_foreign
    FOREIGN KEY (planoid) REFERENCES public.planos (id) ON DELETE RESTRICT,
    ADD CONSTRAINT organizacoes_usuarioresponsavelid_foreign
    FOREIGN KEY (usuarioresponsavelid) REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD CONSTRAINT organizacoes_criadoporusuarioid_foreign
    FOREIGN KEY (criadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD CONSTRAINT organizacoes_atualizadoporusuarioid_foreign
    FOREIGN KEY (atualizadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL;

ALTER TABLE public.usuarios
    ADD CONSTRAINT usuarios_organizacaoid_foreign
    FOREIGN KEY (organizacaoid) REFERENCES public.organizacoes (id) ON DELETE RESTRICT,
    ADD CONSTRAINT usuarios_perfilid_foreign
    FOREIGN KEY (perfilid) REFERENCES public.perfis (id) ON DELETE RESTRICT;

ALTER TABLE public.perfil_permissao
    ADD CONSTRAINT perfil_permissao_perfilid_foreign
    FOREIGN KEY (perfilid) REFERENCES public.perfis (id) ON DELETE CASCADE,
    ADD CONSTRAINT perfil_permissao_permissaoid_foreign
    FOREIGN KEY (permissaoid) REFERENCES public.permissoes (id) ON DELETE CASCADE,
    ADD CONSTRAINT perfil_permissao_criadoporusuarioid_foreign
    FOREIGN KEY (criadoporusuarioid) REFERENCES public.usuarios (id) ON DELETE SET NULL;

ALTER TABLE public.log
    ADD CONSTRAINT log_organizacaoid_foreign
    FOREIGN KEY (organizacaoid) REFERENCES public.organizacoes (id) ON DELETE RESTRICT,
    ADD CONSTRAINT log_feitoporusuarioid_foreign
    FOREIGN KEY (feitoporusuarioid) REFERENCES public.usuarios (id) ON DELETE RESTRICT;

ALTER TABLE public.configuracao_global
    ADD CONSTRAINT configuracao_global_atualizadoporusuarioid_foreign
    FOREIGN KEY (atualizadoporusuarioid) REFERENCES public.usuarios (id);

ALTER TABLE public.mensalidades_pix
    ADD CONSTRAINT mensalidades_pix_organizacaoid_fkey
    FOREIGN KEY (organizacaoid) REFERENCES public.organizacoes (id);

ALTER TABLE public.tentativas_mensalidade_pix
    ADD CONSTRAINT tentativas_mensalidade_pix_mensalidadeid_fkey
    FOREIGN KEY (mensalidadeid) REFERENCES public.mensalidades_pix (id);

ALTER TABLE public.assinaturas_credito
    ADD CONSTRAINT assinaturas_credito_organizacaoid_fkey
    FOREIGN KEY (organizacaoid) REFERENCES public.organizacoes (id) ON DELETE RESTRICT;

ALTER TABLE public.mensalidades_credito
    ADD CONSTRAINT mensalidades_credito_organizacaoid_fkey
    FOREIGN KEY (organizacaoid) REFERENCES public.assinaturas_credito (organizacaoid) ON DELETE RESTRICT,
    ADD CONSTRAINT mensalidades_credito_transferida_pix_id_fkey
    FOREIGN KEY (transferida_pix_id) REFERENCES public.mensalidades_pix (id) ON DELETE RESTRICT;
