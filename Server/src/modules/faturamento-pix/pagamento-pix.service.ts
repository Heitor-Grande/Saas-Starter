import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';
import { garantirMensalidadeAtivacaoPix } from './gerar-mensalidades';
import {
  consultarOrdersPix,
  MercadoPagoRateLimit,
  statusReembolsoPix,
  validarOrderPix,
} from './mercado-pago';

type Tentativa = {
  id: string;
  mensalidadeid: string;
  organizacaoid: number;
  order_id: string | null;
  chave_idempotencia: string;
  email_pagador: string | null;
  valor: string;
  expira_em: Date | null;
};

const pagamentoElegivel = `proxima_consulta_em <= now()
  AND (ultima_consulta_pagamento_em IS NULL OR ultima_consulta_pagamento_em
    + make_interval(secs => COALESCE((SELECT polling_pagamento_backend FROM configuracao_global WHERE id = 1), 60)) <= now())`;

const reembolsoElegivel = `proxima_consulta_reembolso_em <= now()
  AND (ultima_consulta_reembolso_em IS NULL OR ultima_consulta_reembolso_em
    + make_interval(secs => COALESCE((SELECT polling_reembolso_backend FROM configuracao_global WHERE id = 1), 60)) <= now())`;

@Injectable()
export class PagamentoPixService {
  /** Lista as mensalidades e a tentativa mais recente da organização autenticada. */
  async listar(organizacao: number) {
    const { rows: organizacoes } = await postgresPool.query<{
      metodo: string;
      status: string;
      geracao_inicial: string | null;
      intervalo: number;
    }>(
      `SELECT opcao_pagamento AS metodo, status_pagamento AS status,
              (primeira_competencia_pix + 9)::text AS geracao_inicial,
              COALESCE((SELECT polling_pagamento_frontend FROM configuracao_global WHERE id = 1), 60) AS intervalo
       FROM organizacoes WHERE id = $1`,
      [organizacao],
    );
    const contexto = organizacoes[0];
    if (!contexto) throw new NotFoundException('Organização não encontrada.');
    const { rows } = await postgresPool.query(
      `SELECT m.id, m.competencia::text, m.vencimento::text, m.valor, m.quitado_em,
              t.status AS tentativa_status, t.expira_em, t.status_reembolso,
              CASE WHEN t.status = 'PENDENTE' AND t.expira_em > now() THEN t.qr_code END AS qr_code,
              CASE WHEN t.status = 'PENDENTE' AND t.expira_em > now() THEN t.qr_code_base64 END AS qr_code_base64
       FROM mensalidades_pix m
       LEFT JOIN LATERAL (
         SELECT status, expira_em, qr_code, qr_code_base64, status_reembolso
         FROM tentativas_mensalidade_pix WHERE mensalidadeid = m.id
         ORDER BY criado_em DESC, id DESC LIMIT 1
       ) t ON true
       WHERE m.organizacaoid = $1 ORDER BY m.competencia DESC`,
      [organizacao],
    );
    return { ...contexto, mensalidades: rows };
  }

  /** Prepara a primeira mensalidade pendente e reaproveita o fluxo normal de tentativa Pix. */
  async solicitarAtivacao(organizacao: number, usuario: number) {
    const mensalidade = await executarEmTransacao(async (client) => {
      const { rows } = await client.query(
        'SELECT id FROM usuarios WHERE id = $1 AND organizacaoid = $2 AND ativo = true',
        [usuario, organizacao],
      );
      if (!rows[0]) throw new NotFoundException('Organização não encontrada.');
      return garantirMensalidadeAtivacaoPix(client, organizacao);
    });
    if (!mensalidade)
      throw new ConflictException(
        'Nenhuma mensalidade inicial disponível para pagamento via Pix.',
      );
    return this.solicitar(mensalidade, organizacao, usuario);
  }

  /** Reserva uma tentativa persistente e solicita a Order com o valor da mensalidade. */
  async solicitar(mensalidade: string, organizacao: number, usuario: number) {
    const tentativa = await executarEmTransacao(async (client) => {
      const { rows } = await client.query<{
        valor: string;
        quitado_em: Date | null;
        email: string;
        metodo: string;
      }>(
        `SELECT m.valor, m.quitado_em, u.email, o.opcao_pagamento AS metodo FROM mensalidades_pix m
         JOIN organizacoes o ON o.id = m.organizacaoid
         JOIN usuarios u ON u.id = $3 AND u.organizacaoid = m.organizacaoid
         WHERE m.id = $1 AND m.organizacaoid = $2 FOR UPDATE OF m`,
        [mensalidade, organizacao, usuario],
      );
      const registro = rows[0];
      if (!registro) throw new NotFoundException('Mensalidade não encontrada.');
      if (registro.metodo !== 'PIX')
        throw new ConflictException(
          'O método de pagamento da organização não é Pix.',
        );
      if (registro.quitado_em)
        throw new ConflictException('A mensalidade já está quitada.');
      const ativa = await client.query<{ id: string }>(
        `SELECT id FROM tentativas_mensalidade_pix
         WHERE mensalidadeid = $1 AND status IN ('CRIANDO', 'PENDENTE')`,
        [mensalidade],
      );
      if (ativa.rows[0]) return ativa.rows[0].id;
      const id = randomUUID();
      await client.query(
        `INSERT INTO tentativas_mensalidade_pix
         (id, mensalidadeid, chave_idempotencia, email_pagador, valor, status)
         VALUES ($1, $2, $3, $4, $5, 'CRIANDO')`,
        [id, mensalidade, randomUUID(), registro.email, registro.valor],
      );
      return id;
    });
    await this.processar(tentativa);
    return this.listar(organizacao);
  }

  /** Processa um lote limitado de tentativas elegíveis sem exigir sessão de usuário. */
  async verificarPendencias(): Promise<void> {
    const { rows } = await postgresPool.query<{ id: string }>(
      `SELECT id FROM tentativas_mensalidade_pix
       WHERE status IN ('CRIANDO', 'PENDENTE') AND ${pagamentoElegivel}
       ORDER BY proxima_consulta_em LIMIT 10`,
    );
    for (const { id } of rows) {
      if (await this.processar(id)) break;
    }
  }

  /** Consulta pagamentos confirmados em lotes e atualiza somente a informação de reembolso. */
  async sincronizarReembolsos(): Promise<void> {
    const { rows } = await postgresPool.query<{ id: string }>(
      `SELECT id FROM tentativas_mensalidade_pix
       WHERE status = 'CONFIRMADA' AND order_id IS NOT NULL
         AND status_reembolso IS DISTINCT FROM 'REEMBOLSADO'
         AND ${reembolsoElegivel}
       ORDER BY proxima_consulta_reembolso_em, id LIMIT 20`,
    );

    for (const { id } of rows) {
      const limitado = await executarEmTransacao(async (client) => {
        const { rows: tentativas } = await client.query<{
          order_id: string;
          mensalidadeid: string;
          valor: string;
        }>(
          `SELECT order_id, mensalidadeid, valor FROM tentativas_mensalidade_pix
           WHERE id = $1 AND status = 'CONFIRMADA' AND order_id IS NOT NULL
             AND status_reembolso IS DISTINCT FROM 'REEMBOLSADO'
             AND ${reembolsoElegivel} FOR UPDATE SKIP LOCKED`,
          [id],
        );
        const tentativa = tentativas[0];
        if (!tentativa) return false;

        let status: ReturnType<typeof statusReembolsoPix> = null;
        let espera = 0;
        let atingiuLimite = false;
        try {
          const order = await consultarOrdersPix(
            `/${encodeURIComponent(tentativa.order_id)}`,
            'GET',
          );
          if (
            order.id !== tentativa.order_id ||
            order.external_reference !== tentativa.mensalidadeid ||
            order.total_amount !== tentativa.valor
          ) {
            throw new Error('A Order diverge da tentativa Pix registrada.');
          }
          status = statusReembolsoPix(order);
        } catch (erro) {
          if (erro instanceof MercadoPagoRateLimit) {
            atingiuLimite = true;
            espera = Math.min(86_400, erro.esperaSegundos);
          }
        }
        await client.query(
          `UPDATE tentativas_mensalidade_pix
           SET status_reembolso = COALESCE($2, status_reembolso),
               ultima_consulta_reembolso_em = clock_timestamp(),
               proxima_consulta_reembolso_em = clock_timestamp() + make_interval(secs => $3)
           WHERE id = $1`,
          [id, status, espera],
        );
        return atingiuLimite;
      });
      if (limitado) break;
    }
  }

  /** Serializa operações da tentativa, valida a Order e confirma a quitação atomicamente. */
  private async processar(id: string): Promise<boolean> {
    return executarEmTransacao(async (client) => {
      const { rows } = await client.query<Tentativa>(
        `SELECT t.*, m.organizacaoid FROM tentativas_mensalidade_pix t
         JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE t.id = $1 AND t.status IN ('CRIANDO', 'PENDENTE')
           AND ${pagamentoElegivel} FOR UPDATE OF t SKIP LOCKED`,
        [id],
      );
      const t = rows[0];
      if (!t) return false;
      let resultado: ReturnType<typeof validarOrderPix>;
      let orderId: string;
      let expiraEm: Date;
      try {
        const rota = t.order_id ? `/${encodeURIComponent(t.order_id)}` : '';
        const order = t.order_id
          ? await consultarOrdersPix(rota, 'GET')
          : await consultarOrdersPix('', 'POST', t.chave_idempotencia, {
              type: 'online',
              processing_mode: 'automatic',
              external_reference: t.mensalidadeid,
              total_amount: t.valor,
              payer: { email: t.email_pagador },
              transactions: {
                payments: [
                  {
                    amount: t.valor,
                    expiration_time: 'PT30M',
                    payment_method: { id: 'pix', type: 'bank_transfer' },
                  },
                ],
              },
            });
        orderId = order.id;
        const criadaEm = Date.parse(order.created_date ?? '');
        expiraEm = new Date(
          (Number.isFinite(criadaEm) ? criadaEm : Date.now()) + 30 * 60_000,
        );
        resultado = validarOrderPix(
          order,
          t.mensalidadeid,
          t.valor,
          t.order_id ?? undefined,
        );
        if (
          resultado.status === 'PENDENTE' &&
          t.expira_em &&
          t.expira_em.getTime() <= Date.now() &&
          (order.status === 'created' || order.status === 'action_required')
        ) {
          const cancelada = await consultarOrdersPix(
            `${rota}/cancel`,
            'POST',
            t.id,
          );
          resultado = validarOrderPix(
            cancelada,
            t.mensalidadeid,
            t.valor,
            orderId,
          );
        }
      } catch (erro) {
        const limitado = erro instanceof MercadoPagoRateLimit;
        const espera = limitado ? Math.min(86_400, erro.esperaSegundos) : 60;
        await client.query(
          `UPDATE tentativas_mensalidade_pix
           SET ultima_consulta_pagamento_em = clock_timestamp(),
               proxima_consulta_em = clock_timestamp() + make_interval(secs => $2) WHERE id = $1`,
          [id, espera],
        );
        return limitado;
      }
      await client.query(
        `UPDATE tentativas_mensalidade_pix SET order_id = $2, status = $3, email_pagador = NULL,
           qr_code = COALESCE($4, qr_code), qr_code_base64 = COALESCE($5, qr_code_base64),
           expira_em = COALESCE(expira_em, $6),
           confirmado_em = CASE WHEN $3 = 'CONFIRMADA' THEN now() ELSE NULL END,
           ultima_consulta_pagamento_em = clock_timestamp(),
           proxima_consulta_em = clock_timestamp()
         WHERE id = $1`,
        [
          id,
          orderId,
          resultado.status,
          resultado.metodo?.qr_code ?? null,
          resultado.metodo?.qr_code_base64 ?? null,
          expiraEm,
        ],
      );
      if (resultado.status === 'CONFIRMADA') {
        await client.query(
          'SELECT id FROM organizacoes WHERE id = $1 FOR UPDATE',
          [t.organizacaoid],
        );
        await client.query(
          'UPDATE mensalidades_pix SET quitado_em = now() WHERE id = $1 AND quitado_em IS NULL',
          [t.mensalidadeid],
        );
        await client.query(
          `UPDATE organizacoes o SET status_pagamento = CASE
            WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id
              AND m.quitado_em IS NULL AND m.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN 'ATRASADO'
            WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id AND m.quitado_em IS NULL) THEN 'PENDENTE'
            ELSE 'PAGO' END WHERE o.id = $1`,
          [t.organizacaoid],
        );
      }
      return false;
    });
  }
}
