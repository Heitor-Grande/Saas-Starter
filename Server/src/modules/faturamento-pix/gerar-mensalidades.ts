import type { PoolClient } from 'pg';
import { criarLog } from '../../util/criar-log/criar-log';

type MensalidadeGerada = {
  id: string;
  organizacaoid: number;
  competencia: string;
  vencimento: string;
  valor: string;
};

/** Audita a criação da mensalidade no mesmo commit da cobrança. */
async function auditarMensalidade(
  client: PoolClient,
  mensalidade: MensalidadeGerada,
  usuario: number | null,
): Promise<void> {
  await criarLog(
    {
      organizacaoid: mensalidade.organizacaoid,
      feitoporusuarioid: usuario,
      feitoem: new Date(),
      acao: 'post',
      depois: { ...mensalidade, origem: 'faturamento_pix' },
    },
    client,
  );
}

/** Garante a primeira mensalidade de uma organização Pix pendente e devolve seu ID. */
export async function garantirMensalidadeAtivacaoPix(
  client: PoolClient,
  organizacaoId: number,
  usuario: number,
): Promise<string | undefined> {
  const { rows: geradas } = await client.query<MensalidadeGerada>(
    `INSERT INTO mensalidades_pix (id, organizacaoid, competencia, vencimento, valor)
     SELECT gen_random_uuid(), o.id, o.primeira_competencia_pix,
            public.vencimento_mensalidade_pix(o.primeira_competencia_pix, o.datacriacao::date),
            p.valor
     FROM organizacoes o JOIN planos p ON p.id = o.planoid
     WHERE o.id = $1 AND o.opcao_pagamento = 'PIX' AND o.status_pagamento = 'PENDENTE'
       AND o.primeira_competencia_pix IS NOT NULL AND p.valor > 0
       AND NOT EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id)
     ON CONFLICT (organizacaoid, competencia) DO NOTHING
     RETURNING id, organizacaoid, competencia::text, vencimento::text, valor`,
    [organizacaoId],
  );
  if (geradas[0]) {
    await auditarMensalidade(client, geradas[0], usuario);
    return geradas[0].id;
  }
  const { rows } = await client.query<{ id: string }>(
    `SELECT m.id FROM mensalidades_pix m
     JOIN organizacoes o ON o.id = m.organizacaoid AND o.primeira_competencia_pix = m.competencia
     WHERE o.id = $1 AND o.opcao_pagamento = 'PIX' AND o.status_pagamento = 'PENDENTE'
       AND m.quitado_em IS NULL`,
    [organizacaoId],
  );
  return rows[0]?.id;
}

/** Persiste competências elegíveis até a data civil informada e retorna o total gerado. */
export async function gerarMensalidadesPix(
  client: PoolClient,
  hoje: string,
): Promise<number> {
  const { rows } = await client.query<MensalidadeGerada>(
    `INSERT INTO mensalidades_pix (id, organizacaoid, competencia, vencimento, valor)
     SELECT gen_random_uuid(), o.id, mes.competencia::date,
            calendario.vencimento, p.valor
     FROM organizacoes o
     JOIN planos p ON p.id = o.planoid
     CROSS JOIN LATERAL generate_series(
       o.primeira_competencia_pix::timestamp,
       date_trunc('month', ($1::date + 5)::timestamp),
       interval '1 month'
     ) AS mes(competencia)
     CROSS JOIN LATERAL (
       SELECT public.vencimento_mensalidade_pix(mes.competencia::date, o.datacriacao::date) AS vencimento
     ) AS calendario
     WHERE o.opcao_pagamento = 'PIX'
       AND calendario.vencimento - 5 <= $1::date
       AND p.valor > 0
       AND NOT EXISTS (
         SELECT 1 FROM mensalidades_pix m
         WHERE m.organizacaoid = o.id AND m.competencia = mes.competencia::date
       )
     ON CONFLICT (organizacaoid, competencia) DO NOTHING
     RETURNING id, organizacaoid, competencia::text, vencimento::text, valor`,
    [hoje],
  );
  for (const mensalidade of rows) {
    await auditarMensalidade(client, mensalidade, null);
  }
  return rows.length;
}
