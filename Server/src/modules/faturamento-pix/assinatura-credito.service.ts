import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { criarLog } from '../../util/criar-log/criar-log';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';

const STATUS_CANCELAVEL = ['authorized', 'pending', 'paused'];

type Assinatura = {
  id: string;
  external_reference: string;
  status: 'authorized' | 'paused' | 'canceled' | 'cancelled' | 'pending';
  init_point?: string;
  auto_recurring: { transaction_amount: number; currency_id: string };
};

type Fatura = {
  id: number;
  preapproval_id: string;
  currency_id: string;
  transaction_amount: string | number;
  debit_date: string;
  last_modified: string;
  status: string;
  payment?: { status?: string };
};

type Registro = {
  organizacaoid: number;
  referencia: string;
  assinatura_id: string | null;
  valor: string;
  status: string;
};

type AtivacaoPendente = {
  organizacaoid: number;
  assinatura_id: string | null;
  status: string;
  referencia: string;
  email: string;
  envio_iniciado_em: Date | null;
};

const ESPERA_ENVIO_INCONCLUSIVO_MS = 5 * 60_000;

class ErroAssinaturas extends Error {
  /** Guarda o status e um diagnóstico controlado, sem copiar a resposta do provedor. */
  constructor(
    readonly status: number,
    readonly diagnostico: string,
    readonly requestId: string | null,
  ) {
    super('Falha na API de Assinaturas.');
  }
}

/** Resume a falha do provedor sem registrar o corpo da resposta ou credenciais. */
function resumirFalhaAssinatura(erro: unknown): string {
  if (erro instanceof ErroAssinaturas)
    return `HTTP ${erro.status} (${erro.diagnostico})${erro.requestId ? `, ID da requisição ${erro.requestId}` : ''}`;
  if (erro instanceof Error && erro.name === 'TimeoutError')
    return 'tempo limite excedido';
  return 'falha sem resposta HTTP utilizável';
}

/** Confirma a identidade e o estado final da assinatura retornada pelo provedor. */
function confirmaCancelamento(
  assinatura: Assinatura | null,
  registro: Registro,
): assinatura is Assinatura {
  return (
    assinatura?.id === registro.assinatura_id &&
    assinatura.external_reference === registro.referencia &&
    (assinatura.status === 'canceled' || assinatura.status === 'cancelled')
  );
}

/** Identifica o assunto de uma rejeição sem registrar a mensagem original do Mercado Pago. */
function diagnosticarRejeicao(corpo: unknown): string {
  if (!corpo || typeof corpo !== 'object') return 'motivo não informado';
  const { message, error } = corpo as { message?: unknown; error?: unknown };
  const descricao = [message, error]
    .filter((valor): valor is string => typeof valor === 'string')
    .join(' ');
  if (/\bstatus\b|cancel+l?ed|cancelamento/i.test(descricao))
    return 'status ou transição da assinatura';
  if (
    /test user|test account|usu[aá]rio de teste|different (?:countries|sites)|same country|test mode|real users/i.test(
      descricao,
    )
  )
    return 'conta do pagador ou ambiente de teste';
  if (/card.?token|card.number|cardholder/i.test(descricao))
    return 'token ou dados do cartão';
  if (/payer|collector|e-?mail/i.test(descricao))
    return 'dados do pagador ou do recebedor';
  if (/back_url|return url/i.test(descricao)) return 'URL de retorno';
  if (
    /transaction_amount|currency|auto_recurring|frequency|start_date|end_date/i.test(
      descricao,
    )
  )
    return 'valor, moeda ou configuração da recorrência';
  return 'motivo não identificado';
}

/** Consulta a API oficial de Assinaturas com timeout e sem registrar dados do cartão. */
async function consultar<T>(
  rota: string,
  dados?: object,
  metodo = dados ? 'POST' : 'GET',
): Promise<T> {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if (!token) throw new Error('Credencial de assinaturas indisponível.');
  const resposta = await fetch(new URL(rota, 'https://api.mercadopago.com'), {
    method: metodo,
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: dados ? JSON.stringify(dados) : undefined,
    signal: AbortSignal.timeout(8_000),
  });
  if (!resposta.ok) {
    const corpo: unknown = await resposta.json().catch(() => null);
    const id = resposta.headers.get('x-request-id');
    const requestId =
      id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
        ? id
        : null;
    throw new ErroAssinaturas(
      resposta.status,
      diagnosticarRejeicao(corpo),
      requestId,
    );
  }
  return (await resposta.json()) as T;
}

@Injectable()
export class AssinaturaCreditoService {
  private readonly logger = new Logger(AssinaturaCreditoService.name);

  /** Reserva uma única assinatura por organização de crédito e solicita autorização ao Mercado Pago. */
  async autorizar(
    organizacaoid: number,
    usuarioid: number,
    token: unknown,
  ): Promise<void> {
    if (typeof token !== 'string' || !/^[a-z0-9_-]{10,128}$/i.test(token)) {
      throw new BadRequestException('Token do cartão inválido.');
    }
    const retorno = process.env.MERCADO_PAGO_ASSINATURAS_BACK_URL;
    if (!retorno || !process.env.MERCADO_PAGO_ACCESS_TOKEN) {
      throw new ServiceUnavailableException(
        'O cartão recorrente está indisponível.',
      );
    }
    const referencia = randomUUID();
    const dados = await executarEmTransacao(async (client) => {
      const { rows } = await client.query<{
        email: string;
        valor: string;
        status_pagamento: string;
        inicio_credito_em: string | null;
      }>(
        `SELECT u.email, p.valor, o.status_pagamento, o.inicio_credito_em::text FROM organizacoes o
         JOIN usuarios u ON u.id = o.usuarioresponsavelid
         JOIN planos p ON p.id = o.planoid
         WHERE o.id = $1 AND u.id = $2 AND o.opcao_pagamento = 'CREDITO'
           AND o.trocando_pagamento_para IS NULL
           AND (o.status_pagamento IN ('PENDENTE', 'ATRASADO') OR o.inicio_credito_em IS NOT NULL)
         FOR UPDATE OF o`,
        [organizacaoid, usuarioid],
      );
      if (!rows[0])
        throw new ForbiddenException(
          'Assinatura indisponível para esta organização.',
        );
      const reserva = await client.query(
        `INSERT INTO assinaturas_credito (organizacaoid, referencia, valor, status)
         SELECT $1::integer, $2::uuid, $3::numeric, 'enviando'
         WHERE $4 = 'PENDENTE' OR $5::date IS NOT NULL OR EXISTS (
           SELECT 1 FROM assinaturas_credito WHERE organizacaoid = $1 AND status = 'cancelled'
         )
         ON CONFLICT (organizacaoid) DO UPDATE
         SET referencia = EXCLUDED.referencia, valor = EXCLUDED.valor,
             status = EXCLUDED.status, assinatura_id = NULL
         WHERE assinaturas_credito.status = 'cancelled'
           OR (assinaturas_credito.status = 'recusada' AND assinaturas_credito.assinatura_id IS NULL)`,
        [
          organizacaoid,
          referencia,
          rows[0].valor,
          rows[0].status_pagamento,
          rows[0].inicio_credito_em,
        ],
      );
      if (!reserva.rowCount)
        throw new ConflictException('Já existe uma solicitação de assinatura.');
      if (rows[0].status_pagamento === 'ATRASADO' && !rows[0].inicio_credito_em)
        await client.query(
          "UPDATE organizacoes SET status_pagamento = 'PENDENTE' WHERE id = $1",
          [organizacaoid],
        );
      await criarLog(
        {
          organizacaoid,
          feitoporusuarioid: usuarioid,
          feitoem: new Date(),
          acao: 'post',
          depois: {
            origem: 'assinatura_credito',
            status: 'enviando',
            status_pagamento:
              rows[0].status_pagamento === 'ATRASADO' &&
              !rows[0].inicio_credito_em
                ? 'PENDENTE'
                : rows[0].status_pagamento,
          },
        },
        client,
      );
      return rows[0];
    });

    try {
      const assinatura = await consultar<Assinatura>('/preapproval', {
        reason: 'Mensalidade da organização',
        external_reference: referencia,
        payer_email: dados.email,
        card_token_id: token,
        auto_recurring: {
          frequency: 1,
          frequency_type: 'months',
          transaction_amount: Number(dados.valor),
          currency_id: 'BRL',
          ...(dados.inicio_credito_em &&
          Date.parse(`${dados.inicio_credito_em}T03:00:00Z`) > Date.now()
            ? { start_date: `${dados.inicio_credito_em}T00:00:00-03:00` }
            : {}),
        },
        back_url: retorno,
        status: 'authorized',
      });
      await this.atualizarAssinatura(assinatura, referencia, true);
    } catch (erro) {
      if (erro instanceof ErroAssinaturas) {
        this.logger.warn(
          `A autorização da assinatura retornou HTTP ${erro.status} no Mercado Pago (${erro.diagnostico}).${erro.requestId ? ` ID da requisição: ${erro.requestId}.` : ''}`,
        );
      } else {
        this.logger.error(
          'Falha ao confirmar o resultado da autorização da assinatura.',
        );
      }
      if (
        erro instanceof ErroAssinaturas &&
        [400, 401, 403, 422].includes(erro.status)
      ) {
        await this.registrarRecusa(organizacaoid, usuarioid, referencia, {
          statusHttp: erro.status,
        });
        if (erro.status === 400 || erro.status === 422) {
          throw new BadRequestException(
            'O Mercado Pago recusou a autorização. Confira os dados do cartão.',
          );
        }
      }
      throw new ServiceUnavailableException(
        'Não foi possível confirmar a solicitação. Consulte o estado da assinatura em Pagamentos.',
      );
    }
  }

  /** Libera e audita a tentativa após rejeição ou busca completa sem assinatura correspondente. */
  async registrarRecusa(
    organizacaoid: number,
    usuarioid: number | null,
    referencia: string,
    motivo: { statusHttp: number } | { conciliacao: 'ausente_no_mercado_pago' },
  ): Promise<boolean> {
    return executarEmTransacao(async (client) => {
      const liberada = await client.query(
        `UPDATE assinaturas_credito SET status = 'recusada'
         WHERE referencia = $1 AND organizacaoid = $2
           AND assinatura_id IS NULL AND status = 'enviando'`,
        [referencia, organizacaoid],
      );
      if (!liberada.rowCount) return false;
      await criarLog(
        {
          organizacaoid,
          feitoporusuarioid: usuarioid,
          feitoem: new Date(),
          acao: 'put',
          antes: { status: 'enviando' },
          depois: {
            origem: 'assinatura_credito',
            status: 'recusada',
            ...motivo,
          },
        },
        client,
      );
      return true;
    });
  }

  /** Cancela a recorrência da organização a pedido do responsável autenticado. */
  async cancelar(organizacaoid: number, usuarioid: number): Promise<void> {
    const {
      rows: [registro],
    } = await postgresPool.query<Registro & { responsavel: boolean }>(
      `SELECT a.*, o.usuarioresponsavelid IS NOT DISTINCT FROM $2 AS responsavel
       FROM organizacoes o
       LEFT JOIN assinaturas_credito a ON a.organizacaoid = o.id
       WHERE o.id = $1 AND o.opcao_pagamento = 'CREDITO'`,
      [organizacaoid, usuarioid],
    );
    if (!registro?.responsavel)
      throw new ForbiddenException(
        'Apenas o responsável pode cancelar a assinatura.',
      );
    if (registro.status === 'cancelled') return;
    if (!registro.assinatura_id || !STATUS_CANCELAVEL.includes(registro.status))
      throw new ConflictException(
        'Nenhuma assinatura está disponível para cancelamento.',
      );

    const rota = `/preapproval/${encodeURIComponent(registro.assinatura_id)}`;
    let assinatura: Assinatura | null = null;
    try {
      assinatura = await consultar<Assinatura>(
        rota,
        // O SDK do Mercado Pago usa "cancelled" na atualização de preapproval.
        { status: 'cancelled' },
        'PUT',
      );
      if (!confirmaCancelamento(assinatura, registro))
        this.logger.warn(
          'PUT de cancelamento no Mercado Pago retornou sem confirmação da assinatura.',
        );
    } catch (erro) {
      this.logger.warn(
        `PUT de cancelamento no Mercado Pago: ${resumirFalhaAssinatura(erro)}.`,
      );
    }
    if (!confirmaCancelamento(assinatura, registro)) {
      // A atualização pode ter sido aplicada mesmo sem uma resposta conclusiva.
      try {
        assinatura = await consultar<Assinatura>(rota);
        if (!confirmaCancelamento(assinatura, registro))
          this.logger.warn(
            'GET após cancelamento no Mercado Pago não confirmou a identidade ou o status da assinatura.',
          );
      } catch (erro) {
        this.logger.warn(
          `GET após cancelamento no Mercado Pago: ${resumirFalhaAssinatura(erro)}.`,
        );
      }
    }
    if (!confirmaCancelamento(assinatura, registro))
      throw new ServiceUnavailableException(
        'Não foi possível confirmar o cancelamento no Mercado Pago.',
      );
    await this.atualizarAssinatura(
      assinatura,
      registro.referencia,
      false,
      usuarioid,
    );
  }

  /** Reconfere as faturas após o cancelamento para transferir cobranças em aberto. */
  async conferirEncerramentoParaTroca(organizacaoid: number): Promise<void> {
    const {
      rows: [registro],
    } = await postgresPool.query<{ assinatura_id: string }>(
      `SELECT a.assinatura_id FROM assinaturas_credito a JOIN organizacoes o ON o.id = a.organizacaoid
       WHERE o.id = $1 AND a.status = 'cancelled' AND o.trocando_pagamento_para = 'PIX'
         AND a.assinatura_id IS NOT NULL`,
      [organizacaoid],
    );
    if (!registro) return;
    try {
      const limite = 50;
      let offset = 0;
      while (true) {
        const parametros = new URLSearchParams({
          preapproval_id: registro.assinatura_id,
          limit: String(limite),
          offset: String(offset),
        });
        const { results, paging } = await consultar<{
          results: Fatura[];
          paging: { total: number };
        }>(`/authorized_payments/search?${parametros}`);
        if (!Array.isArray(results) || !Number.isInteger(paging?.total))
          throw new Error(
            'A consulta das faturas retornou um formato inválido.',
          );
        for (const fatura of results) {
          if (
            fatura.preapproval_id !== registro.assinatura_id ||
            !Number.isSafeInteger(fatura.id)
          )
            throw new Error('Fatura divergente.');
          if (
            ['in_process', 'pending', 'authorized'].includes(
              fatura.payment?.status ?? '',
            )
          )
            throw new ConflictException(
              'Há um pagamento no cartão em processamento. Aguarde a confirmação para concluir a troca.',
            );
          await this.receberFatura(String(fatura.id));
        }
        offset += results.length;
        if (offset >= paging.total) break;
        if (!results.length)
          throw new Error(
            'A consulta das faturas retornou uma página incompleta.',
          );
      }
    } catch (erro) {
      if (erro instanceof ConflictException) throw erro;
      throw new ServiceUnavailableException(
        'Não foi possível conferir as faturas do cartão antes da troca.',
      );
    }
  }

  /** Consulta a assinatura oficial para conciliar a autorização ou o cancelamento. */
  async receberAssinatura(id: string): Promise<Assinatura['status']> {
    const assinatura = await consultar<Assinatura>(`/preapproval/${id}`);
    if (assinatura.id !== id)
      throw new Error('Identificador da assinatura divergente.');
    await this.atualizarAssinatura(assinatura, assinatura.external_reference);
    return assinatura.status;
  }

  /** Atualiza a assinatura notificada e busca a primeira fatura quando a autorização é confirmada. */
  async receberNotificacaoAssinatura(id: string): Promise<void> {
    if ((await this.receberAssinatura(id)) !== 'authorized') return;

    const {
      rows: [assinatura],
    } = await postgresPool.query<{ organizacaoid: number }>(
      'SELECT organizacaoid FROM assinaturas_credito WHERE assinatura_id = $1',
      [id],
    );
    if (assinatura) await this.conciliarAtivacao(assinatura.organizacaoid);
  }

  /** Obtém o endereço oficial de autorização da assinatura pendente da organização. */
  async obterCheckoutPendente(organizacaoid: number): Promise<string> {
    const {
      rows: [registro],
    } = await postgresPool.query<Registro>(
      "SELECT * FROM assinaturas_credito WHERE organizacaoid = $1 AND status = 'pending'",
      [organizacaoid],
    );
    if (!registro?.assinatura_id) {
      throw new ConflictException(
        'Nenhuma assinatura está aguardando autorização.',
      );
    }
    try {
      const assinatura = await consultar<Assinatura>(
        `/preapproval/${registro.assinatura_id}`,
      );
      if (
        assinatura.id !== registro.assinatura_id ||
        assinatura.external_reference !== registro.referencia ||
        assinatura.status !== 'pending' ||
        !assinatura.init_point
      ) {
        throw new Error('Checkout de assinatura indisponível.');
      }
      const url = new URL(assinatura.init_point);
      if (
        ![
          'https://www.mercadopago.com.br',
          'https://www.mercadopago.com',
        ].includes(url.origin) ||
        url.pathname !== '/subscriptions/checkout'
      ) {
        throw new Error('URL de checkout inválida.');
      }
      return url.href;
    } catch {
      throw new ServiceUnavailableException(
        'Não foi possível abrir a autorização no Mercado Pago.',
      );
    }
  }

  /** Confere a referência local e sincroniza a assinatura sem quitar mensalidades. */
  private async atualizarAssinatura(
    assinatura: Assinatura,
    referencia: string,
    criacao = false,
    usuarioid: number | null = null,
  ): Promise<void> {
    const status =
      assinatura.status === 'canceled' ? 'cancelled' : assinatura.status;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(referencia)) {
      if (criacao) throw new Error('Referência da assinatura inválida.');
      return;
    }
    await executarEmTransacao(async (client) => {
      await client.query(
        `SELECT o.id FROM organizacoes o JOIN assinaturas_credito a ON a.organizacaoid = o.id
         WHERE a.referencia = $1 FOR UPDATE OF o`,
        [referencia],
      );
      const {
        rows: [atual],
      } = await client.query<Registro>(
        'SELECT * FROM assinaturas_credito WHERE referencia::text = $1 FOR UPDATE',
        [referencia],
      );
      if (!atual) return;
      if (
        !assinatura.id ||
        assinatura.external_reference !== referencia ||
        (atual.assinatura_id && atual.assinatura_id !== assinatura.id) ||
        assinatura.auto_recurring?.currency_id !== 'BRL' ||
        Number(assinatura.auto_recurring.transaction_amount) !==
          Number(atual.valor) ||
        !['authorized', 'paused', 'cancelled', 'pending'].includes(status)
      ) {
        throw new Error('Assinatura divergente dos dados locais.');
      }
      if (
        (criacao && atual.assinatura_id) ||
        atual.status === 'cancelled' ||
        (atual.assinatura_id && atual.status === status)
      )
        return;
      await client.query(
        'UPDATE assinaturas_credito SET assinatura_id = $2, status = $3 WHERE organizacaoid = $1',
        [atual.organizacaoid, assinatura.id, status],
      );
      if (status === 'cancelled')
        await client.query(
          `UPDATE organizacoes SET status_pagamento = 'ATRASADO'
           WHERE id = $1 AND opcao_pagamento = 'CREDITO' AND trocando_pagamento_para IS DISTINCT FROM 'PIX'`,
          [atual.organizacaoid],
        );
      await criarLog(
        {
          organizacaoid: atual.organizacaoid,
          feitoporusuarioid: usuarioid,
          feitoem: new Date(),
          acao: 'put',
          antes: { status: atual.status },
          depois: { origem: 'assinatura_credito', status },
        },
        client,
      );
    });
  }

  /** Consulta as faturas da assinatura inicial quando a confirmação ainda não consta no banco. */
  async conciliarAtivacao(organizacaoid: number): Promise<void> {
    const [alvo] = await this.listarAtivacoes(organizacaoid);
    if (alvo) await this.consultarFaturasAtivacao(alvo);
  }

  /** Reconsulta as ativações em aberto mesmo quando a tela de pagamentos está fechada. */
  async conciliarAtivacoesPendentes(): Promise<void> {
    for (const alvo of await this.listarAtivacoes()) {
      try {
        await this.consultarFaturasAtivacao(alvo);
      } catch {
        // A falha já é registrada e uma próxima execução pode recuperar a fatura.
      }
    }
  }

  /** Lista assinaturas de crédito cujo primeiro pagamento ainda precisa ser confirmado. */
  private async listarAtivacoes(organizacaoid?: number) {
    const { rows } = await postgresPool.query<AtivacaoPendente>(
      `SELECT a.organizacaoid, a.assinatura_id, a.status, a.referencia, u.email,
              CASE WHEN a.status = 'enviando' THEN (
                SELECT l.feitoem FROM log l
                WHERE l.organizacaoid = a.organizacaoid
                  AND l.depois->>'origem' = 'assinatura_credito'
                  AND l.depois->>'status' = 'enviando'
                ORDER BY l.id DESC LIMIT 1
              ) END AS envio_iniciado_em
       FROM assinaturas_credito a
       JOIN organizacoes o ON o.id = a.organizacaoid
       JOIN usuarios u ON u.id = o.usuarioresponsavelid
       WHERE ($1::integer IS NULL OR a.organizacaoid = $1)
         AND a.status IN ('authorized', 'pending', 'enviando')
         AND o.opcao_pagamento = 'CREDITO'
         AND (a.status IN ('enviando', 'pending') OR o.status_pagamento IN ('PENDENTE', 'ATRASADO')
           OR o.inicio_credito_em <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
         AND NOT EXISTS (
           SELECT 1 FROM mensalidades_credito m
           WHERE m.organizacaoid = a.organizacaoid AND m.assinatura_id = a.assinatura_id
             AND m.quitado_em IS NOT NULL
         )`,
      [organizacaoid ?? null],
    );
    return rows;
  }

  /** Busca uma assinatura após um envio inconclusivo usando a referência original da tentativa. */
  private async localizarAssinatura(
    alvo: AtivacaoPendente,
  ): Promise<string | null> {
    let offset = 0;
    for (;;) {
      const parametros = new URLSearchParams({
        payer_email: alvo.email,
        limit: '50',
        offset: String(offset),
      });
      const { paging, results } = await consultar<{
        paging: { total: number; offset: number };
        results: Pick<Assinatura, 'id' | 'external_reference'>[];
      }>(`/preapproval/search?${parametros}`);
      if (
        !Number.isSafeInteger(paging?.total) ||
        paging.total < 0 ||
        paging.offset !== offset ||
        !Array.isArray(results)
      ) {
        throw new Error('Paginação da busca de assinaturas inválida.');
      }
      const encontrada = results.find(
        (assinatura) => assinatura.external_reference === alvo.referencia,
      );
      if (encontrada) {
        if (!/^[a-f0-9]{32}$/i.test(encontrada.id))
          throw new Error('Identificação da assinatura inválida.');
        return encontrada.id;
      }
      offset += results.length;
      if (offset >= paging.total) return null;
      if (!results.length) throw new Error('Busca de assinaturas incompleta.');
    }
  }

  /** Consulta as faturas da ativação e aplica cada resultado oficial pelo fluxo do webhook. */
  private async consultarFaturasAtivacao(
    alvo: AtivacaoPendente,
  ): Promise<void> {
    try {
      const id = alvo.assinatura_id ?? (await this.localizarAssinatura(alvo));
      if (!id) {
        if (
          alvo.status === 'enviando' &&
          alvo.envio_iniciado_em instanceof Date &&
          Date.now() - alvo.envio_iniciado_em.getTime() >=
            ESPERA_ENVIO_INCONCLUSIVO_MS
        ) {
          await this.registrarRecusa(
            alvo.organizacaoid,
            null,
            alvo.referencia,
            {
              conciliacao: 'ausente_no_mercado_pago',
            },
          );
        }
        return;
      }
      if (
        alvo.status !== 'authorized' &&
        (await this.receberAssinatura(id)) !== 'authorized'
      )
        return;
      const parametros = new URLSearchParams({
        preapproval_id: id,
        limit: '10',
      });
      const { results } = await consultar<{ results: Fatura[] }>(
        `/authorized_payments/search?${parametros}`,
      );
      for (const fatura of results) {
        if (fatura.preapproval_id === id && Number.isSafeInteger(fatura.id)) {
          await this.receberFatura(String(fatura.id));
        }
      }
    } catch {
      this.logger.warn(
        'Falha ao conciliar a ativação do cartão no Mercado Pago.',
      );
      throw new ServiceUnavailableException(
        'Não foi possível consultar a primeira mensalidade.',
      );
    }
  }

  /** Aplica o resultado oficial da fatura e recalcula o acesso a partir das mensalidades persistidas. */
  async receberFatura(id: string): Promise<void> {
    const fatura = await consultar<Fatura>(`/authorized_payments/${id}`);
    if (
      String(fatura.id) !== id ||
      !fatura.preapproval_id ||
      !/^[a-z0-9]+$/i.test(fatura.preapproval_id)
    ) {
      throw new Error('Identificação da fatura inválida.');
    }
    const conhecida = await postgresPool.query(
      'SELECT 1 FROM assinaturas_credito WHERE assinatura_id = $1',
      [fatura.preapproval_id],
    );
    if (!conhecida.rowCount)
      await this.receberAssinatura(fatura.preapproval_id);

    await executarEmTransacao(async (client) => {
      await client.query(
        `SELECT o.id FROM organizacoes o JOIN assinaturas_credito a ON a.organizacaoid = o.id
         WHERE a.assinatura_id = $1 FOR UPDATE OF o`,
        [fatura.preapproval_id],
      );
      const {
        rows: [assinatura],
      } = await client.query<Registro>(
        'SELECT * FROM assinaturas_credito WHERE assinatura_id = $1 FOR UPDATE',
        [fatura.preapproval_id],
      );
      if (!assinatura) return;
      if (
        fatura.currency_id !== 'BRL' ||
        Number(fatura.transaction_amount) !== Number(assinatura.valor) ||
        !Number.isFinite(Date.parse(fatura.debit_date)) ||
        !Number.isFinite(Date.parse(fatura.last_modified))
      ) {
        throw new Error('Fatura divergente dos dados locais.');
      }
      const pago = fatura.payment?.status === 'approved';
      const recusado =
        fatura.payment?.status === 'rejected' || fatura.status === 'recycling';
      const alterada = await client.query(
        `INSERT INTO mensalidades_credito (id, organizacaoid, vencimento, valor, recusada, quitado_em, atualizado_em, assinatura_id)
         VALUES ($1, $2, ($3::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date, $4, $5,
                 CASE WHEN $6::boolean THEN $7::timestamptz END, $7::timestamptz, $8)
         ON CONFLICT (id) DO UPDATE SET
           recusada = (mensalidades_credito.recusada OR EXCLUDED.recusada)
             AND COALESCE(mensalidades_credito.quitado_em, EXCLUDED.quitado_em) IS NULL,
           quitado_em = COALESCE(mensalidades_credito.quitado_em, EXCLUDED.quitado_em),
           atualizado_em = EXCLUDED.atualizado_em
         WHERE mensalidades_credito.organizacaoid = EXCLUDED.organizacaoid
           AND mensalidades_credito.assinatura_id = EXCLUDED.assinatura_id
           AND (mensalidades_credito.atualizado_em < EXCLUDED.atualizado_em
             OR (mensalidades_credito.atualizado_em = EXCLUDED.atualizado_em
                 AND mensalidades_credito.quitado_em IS NULL
                 AND (EXCLUDED.quitado_em IS NOT NULL
                      OR (EXCLUDED.recusada AND NOT mensalidades_credito.recusada))))`,
        [
          id,
          assinatura.organizacaoid,
          fatura.debit_date,
          assinatura.valor,
          recusado,
          pago,
          fatura.last_modified,
          fatura.preapproval_id,
        ],
      );
      if (!alterada.rowCount) return;
      await client.query(
        `UPDATE organizacoes SET status_pagamento = CASE
           WHEN $2 = 'cancelled' OR EXISTS (
             SELECT 1 FROM mensalidades_credito WHERE organizacaoid = $1 AND assinatura_id = $3
               AND quitado_em IS NULL AND transferida_pix_id IS NULL
               AND (recusada OR vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
           ) OR EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = $1
             AND m.quitado_em IS NULL AND m.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
           THEN 'ATRASADO'
           WHEN EXISTS (SELECT 1 FROM mensalidades_pix m WHERE m.organizacaoid = $1 AND m.quitado_em IS NULL)
             THEN status_pagamento
           WHEN EXISTS (
             SELECT 1 FROM mensalidades_credito WHERE organizacaoid = $1 AND assinatura_id = $3
               AND quitado_em IS NOT NULL
           ) THEN 'PAGO'
           ELSE status_pagamento END
         WHERE id = $1 AND opcao_pagamento = 'CREDITO' AND trocando_pagamento_para IS DISTINCT FROM 'PIX'`,
        [assinatura.organizacaoid, assinatura.status, fatura.preapproval_id],
      );
      await criarLog(
        {
          organizacaoid: assinatura.organizacaoid,
          feitoporusuarioid: null,
          feitoem: new Date(),
          acao: 'put',
          depois: {
            origem: 'assinatura_credito',
            fatura: id,
            status: fatura.payment?.status ?? fatura.status,
          },
        },
        client,
      );
    });
  }
}
