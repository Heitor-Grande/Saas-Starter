import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { criarLog } from '../../util/criar-log/criar-log';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';
import { garantirMensalidadeAtivacaoPix } from './gerar-mensalidades';
import {
  consultarOrdersPix,
  ErroOrdersPix,
  type OrderPix,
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
  status: string;
  status_reembolso: string | null;
};

@Injectable()
export class PagamentoPixService {
  private readonly logger = new Logger(PagamentoPixService.name);

  /** Lista as mensalidades e a tentativa mais recente da organização autenticada. */
  async listar(organizacao: number) {
    const { rows: organizacoes } = await postgresPool.query<{
      metodo: string;
      status: string;
      geracao_inicial: string | null;
      intervalo_atualizacao_pix_segundos: number;
    }>(
      `SELECT opcao_pagamento AS metodo, status_pagamento AS status,
              CASE WHEN primeira_competencia_pix IS NOT NULL THEN
                GREATEST(datacriacao::date,
                  public.vencimento_mensalidade_pix(primeira_competencia_pix, datacriacao::date) - 5
                )::text
              END AS geracao_inicial,
              COALESCE((SELECT intervalo_atualizacao_pix_segundos
                FROM configuracao_global WHERE id = 1), 5) AS intervalo_atualizacao_pix_segundos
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
      return garantirMensalidadeAtivacaoPix(client, organizacao, usuario);
    });
    if (!mensalidade)
      throw new ConflictException(
        'Nenhuma mensalidade inicial disponível para pagamento via Pix.',
      );
    return this.solicitar(mensalidade, organizacao, usuario);
  }

  /** Reserva uma tentativa persistente e solicita a Order com o valor da mensalidade. */
  async solicitar(mensalidade: string, organizacao: number, usuario: number) {
    let tentativa = await this.reservarTentativa(
      mensalidade,
      organizacao,
      usuario,
    );
    if (await this.processar(tentativa, usuario)) {
      tentativa = await this.reservarTentativa(
        mensalidade,
        organizacao,
        usuario,
      );
      await this.processar(tentativa, usuario);
    }
    return this.listar(organizacao);
  }

  /** Reutiliza a tentativa ativa ou reserva uma nova para uma mensalidade em aberto. */
  private async reservarTentativa(
    mensalidade: string,
    organizacao: number,
    usuario: number,
  ) {
    return executarEmTransacao(async (client) => {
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
  }

  /** Atualiza a tentativa correspondente à Order autenticada pelo webhook. */
  async receberNotificacao(orderId: string): Promise<void> {
    await executarEmTransacao(async (client) => {
      const { rows } = await client.query<Tentativa>(
        `SELECT t.*, m.organizacaoid FROM tentativas_mensalidade_pix t
         JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE t.order_id = $1 FOR UPDATE OF t`,
        [orderId],
      );
      const tentativa = rows[0];
      const order = await consultarOrdersPix(
        `/${encodeURIComponent(orderId)}`,
        'GET',
      );
      if (order.id !== orderId)
        throw new Error('Identificador da Order divergente.');
      if (tentativa) {
        await this.aplicarOrder(client, tentativa, order, null);
        return;
      }

      const { rows: locais } = await client.query(
        `SELECT id FROM tentativas_mensalidade_pix
         WHERE order_id = $1 OR (mensalidadeid = $2 AND status = 'CRIANDO')`,
        [orderId, uuidDaReferencia(order.external_reference)],
      );
      if (locais.length)
        throw new Error('Vínculo da Order ainda em processamento.');
    });
  }

  /** Processa a emissão e informa se uma tentativa anterior vencida foi encerrada. */
  private async processar(id: string, usuario: number): Promise<boolean> {
    const resultado = await executarEmTransacao(async (client) => {
      const { rows } = await client.query<Tentativa>(
        `SELECT t.*, m.organizacaoid FROM tentativas_mensalidade_pix t
         JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE t.id = $1 AND t.status IN ('CRIANDO', 'PENDENTE')
         FOR UPDATE OF t`,
        [id],
      );
      const t = rows[0];
      if (
        !t ||
        (t.order_id && t.expira_em && t.expira_em.getTime() > Date.now())
      )
        return false;
      let order = t.order_id
        ? await consultarOrdersPix(`/${encodeURIComponent(t.order_id)}`, 'GET')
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
                  expiration_time: obterValidadePix().duracao,
                  payment_method: { id: 'pix', type: 'bank_transfer' },
                },
              ],
            },
          }).catch(async (erro: unknown) => {
            if (
              !(erro instanceof ErroOrdersPix) ||
              erro.status !== 400 ||
              !erro.codigos.includes('property_value')
            ) {
              throw erro;
            }
            await client.query(
              `UPDATE tentativas_mensalidade_pix
               SET status = 'REJEITADA', email_pagador = NULL WHERE id = $1`,
              [t.id],
            );
            await criarLog(
              {
                organizacaoid: t.organizacaoid,
                feitoporusuarioid: usuario,
                feitoem: new Date(),
                acao: 'put',
                antes: { status: t.status },
                depois: { tentativa_id: t.id, status: 'REJEITADA' },
              },
              client,
            );
            return null;
          });
      if (!order) return 'rejeitada';
      if (
        t.order_id &&
        t.expira_em &&
        t.expira_em.getTime() <= Date.now() &&
        (order.status === 'created' || order.status === 'action_required')
      ) {
        validarOrderPix(order, t.mensalidadeid, t.valor, t.order_id);
        order = await consultarOrdersPix(
          `/${encodeURIComponent(t.order_id)}/cancel`,
          'POST',
          t.id,
        );
      }
      const status = await this.aplicarOrder(client, t, order, usuario);
      return Boolean(
        t.order_id &&
        status &&
        ['EXPIRADA', 'CANCELADA', 'REJEITADA'].includes(status),
      );
    }).catch((erro: unknown) => {
      if (erro instanceof ErroOrdersPix) {
        this.logger.warn(
          `Emissão Pix recusada pela Orders API (HTTP ${erro.status}). Códigos: ${erro.codigos.join(', ') || 'indisponíveis'}.`,
        );
        if (
          erro.status === 409 &&
          erro.codigos.includes('idempotency_key_already_used')
        ) {
          throw new ConflictException(
            'Já houve uma solicitação de Pix para esta tentativa. A cobrança precisa ser conferida no Mercado Pago antes de uma nova emissão.',
          );
        }
      } else {
        const codigo =
          erro &&
          typeof erro === 'object' &&
          'code' in erro &&
          typeof erro.code === 'string' &&
          /^[A-Z0-9]{5}$/.test(erro.code)
            ? ` SQLSTATE ${erro.code}.`
            : '';
        this.logger.error(`Falha no processamento da emissão Pix.${codigo}`);
      }
      throw new ServiceUnavailableException(
        'Não foi possível obter o Pix. Tente novamente em instantes.',
      );
    });
    if (resultado === 'rejeitada')
      throw new ServiceUnavailableException(
        'O Mercado Pago rejeitou os dados da emissão. Tente gerar um novo Pix após a correção.',
      );
    return resultado;
  }

  /** Aplica o estado oficial e registra a quitação na mesma transação. */
  private async aplicarOrder(
    client: PoolClient,
    tentativa: Tentativa,
    order: OrderPix,
    usuario: number | null,
  ): Promise<string> {
    const resultado = validarOrderPix(
      order,
      tentativa.mensalidadeid,
      tentativa.valor,
      tentativa.order_id ?? undefined,
    );
    const reembolso = statusReembolsoPix(order);
    if (
      reembolso &&
      tentativa.status !== 'CONFIRMADA' &&
      resultado.metodo?.id !== 'pix'
    )
      throw new Error('Reembolso sem pagamento Pix verificável.');
    const status =
      tentativa.status === 'CONFIRMADA' ||
      (reembolso && resultado.metodo?.id === 'pix')
        ? 'CONFIRMADA'
        : resultado.status;
    if (
      status === 'PENDENTE' &&
      !['CRIANDO', 'PENDENTE'].includes(tentativa.status)
    )
      return tentativa.status;
    if (
      tentativa.status === 'CONFIRMADA' &&
      (!reembolso ||
        tentativa.status_reembolso === reembolso ||
        tentativa.status_reembolso === 'REEMBOLSADO')
    )
      return tentativa.status;

    const criadaEm = Date.parse(order.created_date ?? '');
    const expiraEm = new Date(
      (Number.isFinite(criadaEm) ? criadaEm : Date.now()) +
        obterValidadePix().milissegundos,
    );
    await client.query(
      `UPDATE tentativas_mensalidade_pix SET order_id = $2, status = $3, email_pagador = NULL,
         qr_code = COALESCE($4, qr_code), qr_code_base64 = COALESCE($5, qr_code_base64),
         expira_em = COALESCE(expira_em, $6),
         confirmado_em = CASE WHEN $3 = 'CONFIRMADA' THEN COALESCE(confirmado_em, now()) ELSE confirmado_em END,
         status_reembolso = COALESCE($7, status_reembolso)
       WHERE id = $1`,
      [
        tentativa.id,
        order.id,
        status,
        resultado.metodo?.qr_code ?? null,
        resultado.metodo?.qr_code_base64 ?? null,
        expiraEm,
        reembolso,
      ],
    );
    if (
      status !== tentativa.status ||
      (reembolso && reembolso !== tentativa.status_reembolso)
    ) {
      await criarLog(
        {
          organizacaoid: tentativa.organizacaoid,
          feitoporusuarioid: usuario,
          feitoem: new Date(),
          acao: 'put',
          antes: {
            status: tentativa.status,
            status_reembolso: tentativa.status_reembolso,
          },
          depois: {
            order_id: order.id,
            mensalidadeid: tentativa.mensalidadeid,
            status,
            status_reembolso: reembolso ?? tentativa.status_reembolso,
          },
        },
        client,
      );
    }
    if (status === 'CONFIRMADA' && tentativa.status !== 'CONFIRMADA') {
      await client.query(
        'SELECT id FROM organizacoes WHERE id = $1 FOR UPDATE',
        [tentativa.organizacaoid],
      );
      await client.query(
        'UPDATE mensalidades_pix SET quitado_em = now() WHERE id = $1 AND quitado_em IS NULL',
        [tentativa.mensalidadeid],
      );
      await client.query(
        `UPDATE organizacoes o SET status_pagamento = CASE
            WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id
              AND m.quitado_em IS NULL AND m.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN 'ATRASADO'
            ELSE 'PAGO' END WHERE o.id = $1`,
        [tentativa.organizacaoid],
      );
    }
    return status;
  }
}

/** Retorna a referência quando ela pode ser consultada como UUID da mensalidade. */
function uuidDaReferencia(referencia: string): string | null {
  return typeof referencia === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      referencia,
    )
    ? referencia
    : null;
}

/** Converte a duração ISO 8601 configurada para o intervalo aceito pelo Pix. */
function obterValidadePix(): { duracao: string; milissegundos: number } {
  const duracao = process.env.MERCADO_PAGO_EXPIRATION_TIME?.trim() || 'PT30M';
  const partes =
    /^P(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duracao);
  const [, dias = '0', horas = '0', minutos = '0', segundos = '0'] =
    partes ?? [];
  const totalSegundos =
    Number(dias) * 86_400 +
    Number(horas) * 3_600 +
    Number(minutos) * 60 +
    Number(segundos);
  if (totalSegundos < 1_800 || totalSegundos > 2_592_000) {
    throw new Error(
      'MERCADO_PAGO_EXPIRATION_TIME deve definir de 30 minutos a 30 dias em ISO 8601.',
    );
  }
  return { duracao, milissegundos: totalSegundos * 1_000 };
}
