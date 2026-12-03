import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';

it('valida que todas as variáveis declaradas estão preenchidas', () => {
  const raiz = resolve(__dirname, '..');
  const envLocal = resolve(raiz, '.env');
  const modelo = parse(readFileSync(resolve(raiz, '.env.dev')));
  const temEnvLocal = existsSync(envLocal);
  const varsDoArquivo = temEnvLocal ? parse(readFileSync(envLocal)) : modelo;
  const noGitHubActions = process.env.GITHUB_ACTIONS === 'true';
  const origem = noGitHubActions
    ? 'GitHub Actions'
    : temEnvLocal
      ? '.env'
      : '.env.dev';
  const variaveis = noGitHubActions ? process.env : varsDoArquivo;
  const chaves = new Set([
    ...Object.keys(modelo),
    ...Object.keys(varsDoArquivo),
  ]);
  const faltantes = [...chaves].filter((nome) => !variaveis[nome]?.trim());

  if (faltantes.length > 0) {
    throw new Error(
      `Variáveis ausentes ou vazias em ${origem}: ${faltantes.join(', ')}`,
    );
  }
});
