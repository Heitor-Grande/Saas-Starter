import nodemailer from 'nodemailer';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { descriptografar } from '../nodeCrypto/nodeCrypto';

type ConfiguracaoSmtp = {
  nome_aplicacao: string;
  smtp_servidor: string | null;
  smtp_porta: number | null;
  smtp_usuario: string | null;
  smtp_senha: string | null;
  smtp_remetente_nome: string | null;
  smtp_remetente_email: string | null;
};

/** Carrega a configuração global e devolve o transporte SMTP e o remetente. */
export async function carregarSmtp() {
  const result = await postgresPool.query<ConfiguracaoSmtp>(
    `SELECT nome_aplicacao, smtp_servidor, smtp_porta, smtp_usuario,
        smtp_senha, smtp_remetente_nome, smtp_remetente_email
       FROM configuracao_global WHERE id = 1`,
  );
  const config = result.rows[0];
  if (
    !config?.smtp_servidor ||
    !config.smtp_porta ||
    !config.smtp_usuario ||
    !config.smtp_senha ||
    !config.smtp_remetente_email
  ) {
    throw new Error('Configuração SMTP incompleta.');
  }

  const transporter = nodemailer.createTransport({
    host: config.smtp_servidor,
    port: config.smtp_porta,
    secure: config.smtp_porta === 465,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user: config.smtp_usuario,
      pass: descriptografar(config.smtp_senha),
    },
  });
  return {
    transporter,
    from: {
      name: config.smtp_remetente_nome || config.nome_aplicacao,
      address: config.smtp_remetente_email,
    },
  };
}
