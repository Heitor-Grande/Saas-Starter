import type { PoolClient } from 'pg';
import { criarLog } from '../../util/criar-log/criar-log';

const MENSALIDADES_VENCIDAS = {
  PIX: `EXISTS (
      SELECT 1 FROM mensalidades_pix m
      WHERE m.organizacaoid = o.id AND m.quitado_em IS NULL AND m.vencimento < $1::date
    )`,
  CREDITO: `(EXISTS (
      SELECT 1 FROM mensalidades_credito m
      JOIN assinaturas_credito a ON a.organizacaoid = m.organizacaoid
        AND a.assinatura_id = m.assinatura_id
      WHERE m.organizacaoid = o.id AND m.transferida_pix_id IS NULL AND m.quitado_em IS NULL AND m.vencimento < $1::date
    ) OR EXISTS (
      SELECT 1 FROM mensalidades_pix m
      WHERE m.organizacaoid = o.id AND m.quitado_em IS NULL AND m.vencimento < $1::date
    ) OR (o.inicio_credito_em < $1::date AND NOT EXISTS (
      SELECT 1 FROM mensalidades_credito m JOIN assinaturas_credito a
        ON a.organizacaoid = m.organizacaoid AND a.assinatura_id = m.assinatura_id
      WHERE m.organizacaoid = o.id AND m.quitado_em IS NOT NULL
    )))`,
};

/** Marca e audita organizações com mensalidades em atraso na data civil informada. */
export async function atualizarAtrasos(
  client: PoolClient,
  hoje: string,
  metodo: keyof typeof MENSALIDADES_VENCIDAS,
): Promise<number> {
  const mensalidadeVencida = MENSALIDADES_VENCIDAS[metodo];
  const { rows: candidatas } = await client.query<{
    id: number;
    status_pagamento: string;
  }>(
    `SELECT o.id, o.status_pagamento FROM organizacoes o
     WHERE o.opcao_pagamento = $2 AND o.status_pagamento IN ('PENDENTE', 'PAGO')
       AND ${mensalidadeVencida}
     ORDER BY o.id FOR UPDATE OF o SKIP LOCKED`,
    [hoje, metodo],
  );
  if (!candidatas.length) return 0;

  // Reconfere em um novo snapshot após bloquear as organizações.
  const { rows: alteradas } = await client.query<{ id: number }>(
    `UPDATE organizacoes o SET status_pagamento = 'ATRASADO'
     WHERE o.id = ANY($2::integer[]) AND ${mensalidadeVencida}
     RETURNING o.id`,
    [hoje, candidatas.map(({ id }) => id)],
  );
  const alteradasIds = new Set(alteradas.map(({ id }) => id));
  for (const { id, status_pagamento } of candidatas) {
    if (!alteradasIds.has(id)) continue;
    await criarLog(
      {
        organizacaoid: id,
        feitoporusuarioid: null,
        feitoem: new Date(),
        acao: 'put',
        antes: { status_pagamento },
        depois: {
          status_pagamento: 'ATRASADO',
          origem: 'vencimento_mensalidade',
        },
      },
      client,
    );
  }
  return alteradas.length;
}
