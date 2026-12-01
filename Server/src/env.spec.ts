import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';

const variaveisObrigatorias = [
  'JWT_SECRET',
  'JWT_EXPIRES_IN_SECONDS',
  'RECUPERACAO_SENHA_JWT_EXPIRES_IN_SECONDS',
  'CADASTRO_EMAIL_JWT_EXPIRES_IN_SECONDS',
  'DATABASE_HOST',
  'DATABASE_PORT',
  'DATABASE_USER',
  'DATABASE_PASSWORD',
  'DATABASE_NAME',
  'DATABASE_SSL',
  'BCRYPT_SALT_ROUNDS',
  'PORT',
  'RATE_LIMIT_WINDOW_MS',
  'RATE_LIMIT_MAX',
  'CRYPTO_ALGORITHM',
  'CRYPTO_RANDONBYTES',
  'CRYPTO_TAMANHOCHAVE',
  'CRYPTO_SEPARADOR',
  'NODE_CRYPTO_KEY',
  'SMTP_PASSWORD',
];

it('valida que as variáveis globais estão preenchidas', () => {
  const raiz = resolve(__dirname, '..');
  const envLocal = resolve(raiz, '.env');
  const arquivo = existsSync(envLocal) ? '.env' : '.env.dev';
  const noGitHubActions = process.env.GITHUB_ACTIONS === 'true';
  const origem = noGitHubActions ? 'GitHub Actions' : arquivo;
  const variaveis = noGitHubActions
    ? process.env
    : parse(readFileSync(resolve(raiz, arquivo)));
  const faltantes = variaveisObrigatorias.filter(
    (nome) => !variaveis[nome]?.trim(),
  );

  if (faltantes.length > 0) {
    throw new Error(
      `Variáveis ausentes ou vazias em ${origem}: ${faltantes.join(', ')}`,
    );
  }
});
