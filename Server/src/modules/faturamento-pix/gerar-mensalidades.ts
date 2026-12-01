import type { PoolClient } from 'pg';

/** Garante a primeira mensalidade de uma organização Pix pendente e devolve seu ID. */
export async function garantirMensalidadeAtivacaoPix(
  client: PoolClient,
  organizacaoId: number,
): Promise<string | undefined> {
  await client.query(
    `INSERT INTO mensalidades_pix (id, organizacaoid, competencia, vencimento, valor)
     SELECT gen_random_uuid(), o.id, o.primeira_competencia_pix,
            o.primeira_competencia_pix + 20, p.valor
     FROM organizacoes o JOIN planos p ON p.id = o.planoid
     WHERE o.id = $1 AND o.opcao_pagamento = 'PIX' AND o.status_pagamento = 'PENDENTE'
       AND o.primeira_competencia_pix IS NOT NULL AND p.valor > 0
       AND NOT EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id)
     ON CONFLICT (organizacaoid, competencia) DO NOTHING`,
    [organizacaoId],
  );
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
  organizacaoId: number | null = null,
): Promise<number> {
  const resultado = await client.query(
    `INSERT INTO mensalidades_pix (id, organizacaoid, competencia, vencimento, valor)
     SELECT gen_random_uuid(), o.id, mes.competencia::date,
            mes.competencia::date + 20, p.valor
     FROM organizacoes o
     JOIN planos p ON p.id = o.planoid
     CROSS JOIN LATERAL generate_series(
       o.primeira_competencia_pix::timestamp,
       date_trunc('month', $1::date::timestamp),
       interval '1 month'
     ) AS mes(competencia)
     WHERE o.opcao_pagamento = 'PIX'
       AND ($2::integer IS NULL OR o.id = $2)
       AND mes.competencia::date + 9 <= $1::date
       AND p.valor > 0
       AND NOT EXISTS (
         SELECT 1 FROM mensalidades_pix m
         WHERE m.organizacaoid = o.id AND m.competencia = mes.competencia::date
       )
     ON CONFLICT (organizacaoid, competencia) DO NOTHING`,
    [hoje, organizacaoId],
  );
  return resultado.rowCount ?? 0;
}
