export type UpdateConfiguracaoGlobalDto = {
  nome_aplicacao: string;
  email_suporte?: string | null;
  smtp_servidor?: string | null;
  smtp_porta?: number | null;
  smtp_usuario?: string | null;
  smtp_senha?: string | null;
  smtp_remetente_nome?: string | null;
  smtp_remetente_email?: string | null;
  intervalo_faturamento_pix_segundos?: number;
  intervalo_atualizacao_pix_segundos?: number;
  intervalo_conciliacao_credito_segundos?: number;
};

export type ConfiguracaoGlobalDto = UpdateConfiguracaoGlobalDto & {
  id: 1;
  intervalo_faturamento_pix_segundos: number;
  intervalo_atualizacao_pix_segundos: number;
  intervalo_conciliacao_credito_segundos: number;
  criado_em: Date;
  atualizado_em: Date;
  atualizadoporusuarioid: number | null;
};
