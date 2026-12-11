import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
  consultarOrder,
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
  metodo: 'PIX' | 'CREDITO';
};

type MensalidadeListada = {
  id: string;
  metodo: 'PIX' | 'CREDITO';
  pix_verificavel: boolean;
  cartao_avulso: boolean;
  competencia: string;
  vencimento: string;
  valor: string;
  quitado_em: Date | string | null;
  tentativa_status: string | null;
  status_reembolso?: string | null;
  expira_em?: Date | null;
  qr_code?: string | null;
  qr_code_base64?: string | null;
};

@Injectable()
export class PagamentoPixService {
  private readonly logger = new Logger(PagamentoPixService.name);

  /** Lista as mensalidades e a tentativa mais recente da organização autenticada. */
  async listar(organizacao: number, usuarioid?: number) {
    const { rows: organizacoes } = await postgresPool.query<{
      metodo: string;
      status: string;
      geracao_inicial: string | null;
      intervalo_atualizacao_pix_segundos: number;
      valor_plano: string;
      assinatura_status: string | null;
      assinatura_cancelavel: boolean;
      pode_alterar_pagamento: boolean;
      inicio_credito_em: string | null;
      trocando_pagamento_para: string | null;
    }>(
      `SELECT o.opcao_pagamento AS metodo, o.status_pagamento AS status,
              p.valor AS valor_plano, a.status AS assinatura_status,
              COALESCE(o.usuarioresponsavelid = $2 AND o.opcao_pagamento = 'CREDITO'
                AND a.assinatura_id IS NOT NULL
                AND a.status IN ('authorized', 'paused', 'pending'), false) AS assinatura_cancelavel,
              COALESCE(o.usuarioresponsavelid = $2, false) AS pode_alterar_pagamento,
              o.inicio_credito_em::text, o.trocando_pagamento_para,
              CASE WHEN o.primeira_competencia_pix IS NOT NULL THEN
                GREATEST(o.datacriacao::date,
                  public.vencimento_mensalidade_pix(o.primeira_competencia_pix,
                    COALESCE(make_date(2000, 1, o.dia_vencimento_pix), o.datacriacao::date)) - 5
                )::text
              END AS geracao_inicial,
              COALESCE((SELECT intervalo_atualizacao_pix_segundos
                FROM configuracao_global WHERE id = 1), 5) AS intervalo_atualizacao_pix_segundos
       FROM organizacoes o JOIN planos p ON p.id = o.planoid
       LEFT JOIN assinaturas_credito a ON a.organizacaoid = o.id WHERE o.id = $1`,
      [organizacao, usuarioid ?? null],
    );
    const contexto = organizacoes[0];
    if (!contexto) throw new NotFoundException('Organização não encontrada.');
    const { rows } = await postgresPool.query<MensalidadeListada>(
      `SELECT m.id::text, m.competencia::text, m.vencimento::text, m.valor, m.quitado_em,
              CASE WHEN o.opcao_pagamento = 'CREDITO' AND m.quitado_em IS NULL
                   THEN 'CREDITO' ELSE COALESCE(t.metodo, 'PIX') END AS metodo,
              t.order_id IS NOT NULL AND m.quitado_em IS NULL AS pix_verificavel,
              o.opcao_pagamento = 'CREDITO' AND m.quitado_em IS NULL AS cartao_avulso,
              t.status AS tentativa_status, t.expira_em, t.status_reembolso,
              CASE WHEN t.status = 'PENDENTE' AND t.expira_em > now() THEN t.qr_code END AS qr_code,
              CASE WHEN t.status = 'PENDENTE' AND t.expira_em > now() THEN t.qr_code_base64 END AS qr_code_base64
       FROM mensalidades_pix m
       JOIN organizacoes o ON o.id = m.organizacaoid
       LEFT JOIN LATERAL (
         SELECT status, expira_em, qr_code, qr_code_base64, status_reembolso, order_id, metodo
         FROM tentativas_mensalidade_pix WHERE mensalidadeid = m.id
         ORDER BY (status = 'CONFIRMADA') DESC, criado_em DESC, id DESC LIMIT 1
       ) t ON true
       WHERE m.organizacaoid = $1
       UNION ALL
       SELECT m.id, m.vencimento::text, m.vencimento::text, m.valor, m.quitado_em,
              'CREDITO', false, false,
              CASE WHEN m.transferida_pix_id IS NOT NULL THEN 'TRANSFERIDA' WHEN m.recusada THEN 'RECUSADO' END,
              NULL, NULL, NULL, NULL
       FROM mensalidades_credito m WHERE m.organizacaoid = $1
       ORDER BY vencimento DESC, id DESC`,
      [organizacao],
    );
    return { ...contexto, mensalidades: rows };
  }

  /** Prepara a primeira mensalidade pendente e reaproveita o fluxo normal de tentativa Pix. */
  async solicitarAtivacao(organizacao: number, usuario: number) {
    const mensalidade = await executarEmTransacao(async (client) => {
      await client.query(
        'SELECT id FROM organizacoes WHERE id = $1 FOR UPDATE',
        [organizacao],
      );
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

  /** Muda uma organização com assinatura cancelada para Pix e emite a mensalidade inicial. */
  async migrarParaPix(organizacao: number, usuario: number) {
    await executarEmTransacao(async (client) => {
      const atual = await this.bloquearTroca(client, organizacao, usuario);
      if (atual.metodo === 'PIX') return;
      if (atual.troca !== 'PIX')
        throw new ConflictException('Inicie novamente a troca para Pix.');
      const {
        rows: [assinatura],
      } = await client.query<{ status: string }>(
        'SELECT status FROM assinaturas_credito WHERE organizacaoid = $1',
        [organizacao],
      );
      if (assinatura && !['cancelled', 'recusada'].includes(assinatura.status))
        throw new ConflictException(
          'Aguarde a confirmação do encerramento da assinatura.',
        );
      const { rows: pendencias } = await client.query<{
        id: string;
        competencia: string;
        vencimento: string;
        valor: string;
      }>(
        `SELECT m.id, date_trunc('month', m.vencimento)::date::text AS competencia,
                m.vencimento::text, m.valor
         FROM mensalidades_credito m JOIN assinaturas_credito a
           ON a.organizacaoid = m.organizacaoid AND a.assinatura_id = m.assinatura_id
         WHERE m.organizacaoid = $1 AND m.quitado_em IS NULL AND m.transferida_pix_id IS NULL
         ORDER BY m.vencimento, m.id`,
        [organizacao],
      );
      for (const pendencia of pendencias) {
        const {
          rows: [pix],
        } = await client.query<{ id: string }>(
          `INSERT INTO mensalidades_pix (id, organizacaoid, competencia, vencimento, valor)
           VALUES (gen_random_uuid(), $1, $2, $3, $4)
           ON CONFLICT (organizacaoid, competencia) DO UPDATE SET valor = EXCLUDED.valor
           WHERE mensalidades_pix.quitado_em IS NULL AND mensalidades_pix.valor = EXCLUDED.valor
             AND mensalidades_pix.vencimento = EXCLUDED.vencimento
           RETURNING id`,
          [
            organizacao,
            pendencia.competencia,
            pendencia.vencimento,
            pendencia.valor,
          ],
        );
        if (!pix)
          throw new ConflictException(
            'A competência possui uma cobrança Pix divergente. Confira o histórico antes de concluir a troca.',
          );
        await client.query(
          'UPDATE mensalidades_credito SET transferida_pix_id = $2 WHERE id = $1',
          [pendencia.id, pix.id],
        );
        await criarLog(
          {
            organizacaoid: organizacao,
            feitoporusuarioid: usuario,
            feitoem: new Date(),
            acao: 'put',
            depois: {
              mensalidade_credito: pendencia.id,
              mensalidade_pix: pix.id,
              origem: 'troca_pagamento',
            },
          },
          client,
        );
      }
      const {
        rows: [alterada],
      } = await client.query<{ status_pagamento: string }>(
        `WITH ciclo AS (
           SELECT date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date AS mes,
             (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje
         ), cobertura AS (
           SELECT c.mes, c.hoje,
             ($2 = 'PAGO' OR EXISTS (
               SELECT 1 FROM mensalidades_credito m JOIN assinaturas_credito a
                 ON a.organizacaoid = m.organizacaoid AND a.assinatura_id = m.assinatura_id
               WHERE m.organizacaoid = $1 AND m.quitado_em IS NOT NULL
                 AND m.vencimento >= c.mes AND m.vencimento < c.mes + interval '1 month'
             ) OR EXISTS (
               SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = $1
                 AND m.competencia = c.mes AND m.quitado_em IS NOT NULL
             )) AS pago
           FROM ciclo c
         )
         UPDATE organizacoes o SET opcao_pagamento = 'PIX', trocando_pagamento_para = NULL,
           inicio_credito_em = NULL,
           dia_vencimento_pix = COALESCE((SELECT extract(day FROM max(m.vencimento))::integer FROM mensalidades_credito m
             JOIN assinaturas_credito a ON a.organizacaoid = m.organizacaoid AND a.assinatura_id = m.assinatura_id
             WHERE m.organizacaoid = o.id), extract(day FROM o.inicio_credito_em)::integer, o.dia_vencimento_pix),
           primeira_competencia_pix = CASE WHEN c.pago OR EXISTS (
             SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id
               AND m.competencia = c.mes
           )
             THEN (c.mes + interval '1 month')::date ELSE c.mes END,
           status_pagamento = CASE
             WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id
               AND m.quitado_em IS NULL AND m.vencimento < c.hoje)
             THEN 'ATRASADO' WHEN c.pago THEN 'PAGO' ELSE 'PENDENTE' END
         FROM cobertura c WHERE o.id = $1 RETURNING o.status_pagamento`,
        [organizacao, atual.status],
      );
      await this.auditarTroca(
        client,
        organizacao,
        usuario,
        atual,
        'PIX',
        alterada.status_pagamento,
      );
      if (alterada.status_pagamento === 'PENDENTE' && !pendencias.length)
        await garantirMensalidadeAtivacaoPix(client, organizacao, usuario);
    });
    return this.listar(organizacao, usuario);
  }

  /** Reserva a troca para suspender novas cobranças enquanto a assinatura é encerrada. */
  async prepararTrocaParaPix(
    organizacao: number,
    usuario: number,
  ): Promise<boolean> {
    return executarEmTransacao(async (client) => {
      const atual = await this.bloquearTroca(client, organizacao, usuario);
      if (atual.metodo === 'PIX') return false;
      const {
        rows: [assinatura],
      } = await client.query<{ status: string; assinatura_id: string | null }>(
        'SELECT status, assinatura_id FROM assinaturas_credito WHERE organizacaoid = $1',
        [organizacao],
      );
      if (assinatura?.status === 'enviando')
        throw new ConflictException(
          'A autorização do cartão ainda está em análise. Verifique novamente em instantes.',
        );
      const { rowCount } = await client.query(
        `SELECT 1 FROM tentativas_mensalidade_pix t JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE m.organizacaoid = $1 AND t.metodo = 'CREDITO' AND t.status IN ('CRIANDO', 'PENDENTE')
         LIMIT 1`,
        [organizacao],
      );
      if (rowCount)
        throw new ConflictException(
          'Há um pagamento no cartão em processamento. Aguarde a confirmação para trocar.',
        );
      if (atual.troca !== 'PIX') {
        await client.query(
          "UPDATE organizacoes SET trocando_pagamento_para = 'PIX' WHERE id = $1",
          [organizacao],
        );
        await criarLog(
          {
            organizacaoid: organizacao,
            feitoporusuarioid: usuario,
            feitoem: new Date(),
            acao: 'put',
            depois: { trocando_pagamento_para: 'PIX' },
          },
          client,
        );
      }
      return Boolean(
        assinatura?.assinatura_id && assinatura.status !== 'cancelled',
      );
    });
  }

  /** Bloqueia a organização e confirma que o solicitante é seu responsável. */
  private async bloquearTroca(
    client: PoolClient,
    organizacao: number,
    usuario: number,
  ) {
    const {
      rows: [atual],
    } = await client.query<{
      metodo: 'PIX' | 'CREDITO';
      status: string;
      troca: string | null;
    }>(
      `SELECT opcao_pagamento AS metodo, status_pagamento AS status, trocando_pagamento_para AS troca
         FROM organizacoes WHERE id = $1 AND usuarioresponsavelid = $2 FOR UPDATE`,
      [organizacao, usuario],
    );
    if (!atual)
      throw new ForbiddenException(
        'Apenas o responsável pode alterar a forma de pagamento.',
      );
    return atual;
  }

  /** Audita a forma de pagamento e o status que resultaram da troca. */
  private async auditarTroca(
    client: PoolClient,
    organizacao: number,
    usuario: number,
    atual: { metodo: string; status: string },
    metodo: string,
    status: string,
  ) {
    await criarLog(
      {
        organizacaoid: organizacao,
        feitoporusuarioid: usuario,
        feitoem: new Date(),
        acao: 'put',
        antes: {
          opcao_pagamento: atual.metodo,
          status_pagamento: atual.status,
        },
        depois: {
          opcao_pagamento: metodo,
          status_pagamento: status,
          origem: 'troca_pagamento',
        },
      },
      client,
    );
  }

  /** Encerra os Pix emitidos e agenda a recorrência sem repetir competências existentes. */
  async migrarParaCredito(organizacao: number, usuario: number) {
    await executarEmTransacao(async (client) => {
      const atual = await this.bloquearTroca(client, organizacao, usuario);
      if (atual.troca === 'PIX')
        throw new ConflictException(
          'A troca para Pix ainda está em andamento.',
        );
      if (atual.metodo === 'CREDITO') return;
      const { rows: tentativas } = await client.query<Tentativa>(
        `SELECT t.*, m.organizacaoid FROM tentativas_mensalidade_pix t
         JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE m.organizacaoid = $1 AND m.quitado_em IS NULL
           AND t.status IN ('CRIANDO', 'PENDENTE') FOR UPDATE OF t`,
        [organizacao],
      );
      for (const tentativa of tentativas) {
        if (!tentativa.order_id)
          throw new ConflictException(
            'Uma cobrança Pix ainda está sendo emitida. Aguarde a confirmação para trocar.',
          );
        const rota = `/${encodeURIComponent(tentativa.order_id)}`;
        let order = await consultarOrder(rota, 'GET');
        validarOrderPix(
          order,
          tentativa.mensalidadeid,
          tentativa.valor,
          tentativa.order_id,
        );
        if (['created', 'action_required'].includes(order.status)) {
          order = await consultarOrder(
            `${rota}/cancel`,
            'POST',
            tentativa.id,
          ).catch(() => consultarOrder(rota, 'GET'));
        }
        const status = await this.aplicarOrder(
          client,
          tentativa,
          order,
          usuario,
        );
        if (status === 'PENDENTE')
          throw new ConflictException(
            'O Pix está em processamento. Aguarde a confirmação para trocar.',
          );
      }
      const {
        rows: [alterada],
      } = await client.query<{ status_pagamento: string }>(
        `UPDATE organizacoes o SET opcao_pagamento = 'CREDITO', primeira_competencia_pix = NULL,
           inicio_credito_em = COALESCE(
             (SELECT (max(m.vencimento) + interval '1 month')::date FROM mensalidades_pix m WHERE m.organizacaoid = o.id),
             CASE WHEN o.status_pagamento = 'PAGO' THEN
               public.vencimento_mensalidade_pix(
                 (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 month')::date, o.datacriacao::date)
             END),
           trocando_pagamento_para = NULL WHERE o.id = $1 RETURNING status_pagamento`,
        [organizacao],
      );
      await this.auditarTroca(
        client,
        organizacao,
        usuario,
        atual,
        'CREDITO',
        alterada.status_pagamento,
      );
    });
    return this.listar(organizacao, usuario);
  }

  /** Cobra no cartão uma mensalidade transferida, com referência opaca por tentativa. */
  async pagarNoCartao(
    mensalidade: string,
    organizacao: number,
    usuario: number,
    token: unknown,
    bandeira: unknown,
  ) {
    if (
      typeof token !== 'string' ||
      !/^[a-z0-9_-]{10,128}$/i.test(token) ||
      typeof bandeira !== 'string' ||
      !/^[a-z0-9_]{1,32}$/i.test(bandeira)
    )
      throw new BadRequestException(
        'Os dados de autorização do cartão são inválidos.',
      );
    const tentativa = await this.reservarTentativa(
      mensalidade,
      organizacao,
      usuario,
      'CREDITO',
    );
    await this.processar(tentativa, usuario, { token, bandeira });
    const {
      rows: [resultado],
    } = await postgresPool.query<{ status: string }>(
      'SELECT status FROM tentativas_mensalidade_pix WHERE id = $1',
      [tentativa],
    );
    if (
      resultado &&
      ['REJEITADA', 'CANCELADA', 'EXPIRADA'].includes(resultado.status)
    )
      throw new BadRequestException(
        'O pagamento no cartão não foi aprovado. Confira os dados ou use outro cartão.',
      );
    return this.listar(organizacao, usuario);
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
    return this.listar(organizacao, usuario);
  }

  /** Reutiliza a tentativa ativa ou reserva uma nova para uma mensalidade em aberto. */
  private async reservarTentativa(
    mensalidade: string,
    organizacao: number,
    usuario: number,
    metodo: 'PIX' | 'CREDITO' = 'PIX',
  ) {
    return executarEmTransacao(async (client) => {
      await client.query(
        'SELECT id FROM organizacoes WHERE id = $1 FOR UPDATE',
        [organizacao],
      );
      const { rows } = await client.query<{
        valor: string;
        quitado_em: Date | null;
        email: string;
        metodo: string;
      }>(
        `SELECT m.valor, m.quitado_em, u.email, o.opcao_pagamento AS metodo FROM mensalidades_pix m
         JOIN organizacoes o ON o.id = m.organizacaoid
         JOIN usuarios u ON u.id = $3 AND u.organizacaoid = m.organizacaoid
         WHERE m.id = $1 AND m.organizacaoid = $2 AND o.trocando_pagamento_para IS NULL FOR UPDATE OF m`,
        [mensalidade, organizacao, usuario],
      );
      const registro = rows[0];
      if (!registro) throw new NotFoundException('Mensalidade não encontrada.');
      if (registro.metodo !== metodo)
        throw new ConflictException(
          'A cobrança está disponível pelo meio de pagamento atual da organização.',
        );
      if (registro.quitado_em)
        throw new ConflictException('A mensalidade já está quitada.');
      const ativa = await client.query<{ id: string }>(
        `SELECT id FROM tentativas_mensalidade_pix
         WHERE mensalidadeid = $1 AND status IN ('CRIANDO', 'PENDENTE')`,
        [mensalidade],
      );
      if (ativa.rows[0]) {
        if (metodo === 'CREDITO')
          throw new ConflictException(
            'Já existe um pagamento em processamento para esta mensalidade.',
          );
        return ativa.rows[0].id;
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO tentativas_mensalidade_pix
         (id, mensalidadeid, chave_idempotencia, email_pagador, valor, status, metodo)
         VALUES ($1, $2, $3, $4, $5, 'CRIANDO', $6)`,
        [id, mensalidade, randomUUID(), registro.email, registro.valor, metodo],
      );
      return id;
    });
  }

  /** Concilia Orders Pix pendentes de mensalidades em aberto. */
  async atualizarPendentes(): Promise<void> {
    const { rows } = await postgresPool.query<{
      id: string;
      order_id: string | null;
      criado_em: Date;
      organizacaoid: number;
    }>(
      `SELECT t.id, t.order_id, t.criado_em, m.organizacaoid
       FROM tentativas_mensalidade_pix t
       JOIN mensalidades_pix m ON m.id = t.mensalidadeid
       JOIN organizacoes o ON o.id = m.organizacaoid
       WHERE m.quitado_em IS NULL AND o.opcao_pagamento = t.metodo
         AND ((t.status = 'PENDENTE' AND t.order_id IS NOT NULL)
           OR (t.metodo = 'CREDITO' AND t.status = 'CRIANDO' AND t.order_id IS NULL
             AND t.criado_em < now() - interval '5 minutes'))
       ORDER BY t.criado_em, t.id`,
    );
    for (const tentativa of rows) {
      try {
        if (tentativa.order_id)
          await this.receberNotificacao(tentativa.order_id);
        else await this.recuperarOrderCartao(tentativa);
      } catch {
        this.logger.warn(
          'Falha ao conciliar uma Order Pix pendente. A rotina tentará novamente.',
        );
      }
    }
  }

  /** Resolve uma criação avulsa inconclusiva pela referência exclusiva da tentativa. */
  private async recuperarOrderCartao(tentativa: {
    id: string;
    criado_em: Date;
    organizacaoid: number;
  }): Promise<void> {
    // Uma busca cobre apenas o período permitido pelo provedor.
    if (Date.now() - tentativa.criado_em.getTime() > 29 * 86_400_000) return;
    const consulta = new URLSearchParams({
      begin_date: tentativa.criado_em.toISOString(),
      end_date: new Date().toISOString(),
      external_reference: tentativa.id,
      type: 'online',
      page: '1',
      page_size: '2',
    });
    const resultado = await consultarOrdersPix<{
      data: OrderPix[];
      paging: { total: number };
    }>(`?${consulta}`, 'GET');
    if (
      !Array.isArray(resultado.data) ||
      resultado.paging?.total !== resultado.data.length ||
      resultado.data.length > 1
    )
      throw new Error('Busca de Order avulsa inconclusiva.');
    const [order] = resultado.data;
    if (order) {
      if (order.external_reference !== tentativa.id)
        throw new Error('Referência da Order avulsa divergente.');
      await this.receberNotificacao(order.id);
      return;
    }
    await executarEmTransacao(async (client) => {
      await client.query(
        'SELECT id FROM organizacoes WHERE id = $1 FOR UPDATE',
        [tentativa.organizacaoid],
      );
      const alterada = await client.query(
        `UPDATE tentativas_mensalidade_pix SET status = 'REJEITADA', email_pagador = NULL
         WHERE id = $1 AND status = 'CRIANDO' AND metodo = 'CREDITO' AND order_id IS NULL`,
        [tentativa.id],
      );
      if (!alterada.rowCount) return;
      await criarLog(
        {
          organizacaoid: tentativa.organizacaoid,
          feitoporusuarioid: null,
          feitoem: new Date(),
          acao: 'put',
          depois: {
            tentativa_id: tentativa.id,
            status: 'REJEITADA',
            origem: 'conciliacao_cartao_avulso',
          },
        },
        client,
      );
    });
  }

  /** Consulta a Order informada e atualiza a tentativa com o autor da verificação, quando houver. */
  async receberNotificacao(
    orderId: string,
    usuario: number | null = null,
  ): Promise<void> {
    const order = await consultarOrder(
      `/${encodeURIComponent(orderId)}`,
      'GET',
    );
    if (order.id !== orderId)
      throw new Error('Identificador da Order divergente.');
    await executarEmTransacao(async (client) => {
      const referencia = uuidDaReferencia(order.external_reference);
      await client.query(
        `SELECT o.id FROM organizacoes o JOIN mensalidades_pix m ON m.organizacaoid = o.id
         JOIN tentativas_mensalidade_pix t ON t.mensalidadeid = m.id
         WHERE t.order_id = $1 OR (t.id = $2 AND t.metodo = 'CREDITO') FOR UPDATE OF o`,
        [orderId, referencia],
      );
      const { rows } = await client.query<Tentativa>(
        `SELECT t.*, m.organizacaoid FROM tentativas_mensalidade_pix t
         JOIN mensalidades_pix m ON m.id = t.mensalidadeid
         WHERE t.order_id = $1 OR (t.id = $2 AND t.metodo = 'CREDITO' AND t.order_id IS NULL
           AND t.status = 'CRIANDO') FOR UPDATE OF t`,
        [orderId, referencia],
      );
      const tentativa = rows[0];
      if (tentativa) {
        await this.aplicarOrder(client, tentativa, order, usuario);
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

  /** Consulta a Order da mensalidade autenticada e reaproveita a conciliação do webhook. */
  async verificarPix(
    mensalidade: string,
    organizacao: number,
    usuario: number,
  ) {
    const {
      rows: [local],
    } = await postgresPool.query<{
      quitado_em: Date | null;
      order_id: string | null;
    }>(
      `SELECT m.quitado_em, t.order_id FROM mensalidades_pix m
       LEFT JOIN LATERAL (
         SELECT order_id FROM tentativas_mensalidade_pix
         WHERE mensalidadeid = m.id AND order_id IS NOT NULL
         ORDER BY criado_em DESC, id DESC LIMIT 1
       ) t ON true
       WHERE m.id = $1 AND m.organizacaoid = $2`,
      [mensalidade, organizacao],
    );
    if (!local) throw new NotFoundException('Mensalidade não encontrada.');
    if (!local.quitado_em) {
      if (!local.order_id)
        throw new ConflictException(
          'Nenhum Pix emitido para esta mensalidade.',
        );
      try {
        await this.receberNotificacao(local.order_id, usuario);
      } catch {
        this.logger.warn('Falha ao verificar a Order Pix da mensalidade.');
        throw new ServiceUnavailableException(
          'Não foi possível consultar o pagamento no Mercado Pago.',
        );
      }
    }
    return this.listar(organizacao, usuario);
  }

  /** Processa a emissão e informa se uma tentativa anterior vencida foi encerrada. */
  private async processar(
    id: string,
    usuario: number,
    cartao?: { token: string; bandeira: string },
  ): Promise<boolean> {
    const resultado = await executarEmTransacao(async (client) => {
      await client.query(
        `SELECT o.id FROM organizacoes o JOIN mensalidades_pix m ON m.organizacaoid = o.id
         JOIN tentativas_mensalidade_pix t ON t.mensalidadeid = m.id WHERE t.id = $1 FOR UPDATE OF o`,
        [id],
      );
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
        ? await consultarOrder(`/${encodeURIComponent(t.order_id)}`, 'GET')
        : await consultarOrder('', 'POST', t.chave_idempotencia, {
            type: 'online',
            processing_mode: 'automatic',
            external_reference: cartao ? t.id : t.mensalidadeid,
            total_amount: t.valor,
            payer: { email: t.email_pagador },
            transactions: {
              payments: [
                {
                  amount: t.valor,
                  ...(cartao
                    ? {
                        payment_method: {
                          id: cartao.bandeira,
                          type: 'credit_card',
                          token: cartao.token,
                          installments: 1,
                        },
                      }
                    : {
                        expiration_time: obterValidadePix().duracao,
                        payment_method: { id: 'pix', type: 'bank_transfer' },
                      }),
                },
              ],
            },
          }).catch(async (erro: unknown) => {
            if (
              !(erro instanceof ErroOrdersPix) ||
              erro.status !== 400 ||
              (!cartao && !erro.codigos.includes('property_value'))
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
        order = await consultarOrder(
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
        this.logger.error(`Falha ao processar a cobrança.${codigo}`);
      }
      throw new ServiceUnavailableException(
        cartao
          ? 'Não foi possível confirmar o pagamento no cartão. Consulte o estado da mensalidade em Pagamentos.'
          : 'Não foi possível obter o Pix. Tente novamente em instantes.',
      );
    });
    if (resultado === 'rejeitada')
      throw new ServiceUnavailableException(
        cartao
          ? 'O Mercado Pago recusou os dados do cartão. Confira os dados e tente novamente.'
          : 'O Mercado Pago rejeitou os dados da emissão. Tente gerar um novo Pix após a correção.',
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
      tentativa.metodo === 'CREDITO' ? tentativa.id : tentativa.mensalidadeid,
      tentativa.valor,
      tentativa.order_id ?? undefined,
      tentativa.metodo,
    );
    const reembolso = statusReembolsoPix(order);
    if (
      reembolso &&
      tentativa.status !== 'CONFIRMADA' &&
      resultado.metodo?.type !==
        (tentativa.metodo === 'CREDITO' ? 'credit_card' : 'bank_transfer')
    )
      throw new Error('Reembolso sem pagamento Pix verificável.');
    const status =
      tentativa.status === 'CONFIRMADA' || reembolso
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
              AND m.quitado_em IS NULL AND m.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
              OR (o.opcao_pagamento = 'CREDITO' AND EXISTS (
                SELECT 1 FROM mensalidades_credito m JOIN assinaturas_credito a
                  ON a.organizacaoid = m.organizacaoid AND a.assinatura_id = m.assinatura_id
                WHERE m.organizacaoid = o.id AND m.transferida_pix_id IS NULL AND m.quitado_em IS NULL
                  AND (m.recusada OR m.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
              )) THEN 'ATRASADO'
            WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = o.id AND m.quitado_em IS NULL) THEN status_pagamento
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
