type PagamentoOrder = {
  amount?: string;
  status?: string;
  status_detail?: string;
  payment_method?: {
    id?: string;
    type?: string;
    qr_code?: string;
    qr_code_base64?: string;
  };
};

export type OrderPix = {
  id: string;
  external_reference: string;
  total_amount: string;
  status: string;
  status_detail?: string;
  created_date?: string;
  transactions?: { payments?: PagamentoOrder[] };
};

/** Mapeia somente os estados oficiais de reembolso da Order. */
export function statusReembolsoPix(
  order: OrderPix,
): 'REEMBOLSADO' | 'PARCIAL' | null {
  if (order.status === 'refunded' && order.status_detail === 'refunded')
    return 'REEMBOLSADO';
  if (
    order.status === 'processed' &&
    order.status_detail === 'partially_refunded'
  )
    return 'PARCIAL';
  return null;
}

export class MercadoPagoRateLimit extends Error {
  constructor(readonly esperaSegundos: number) {
    super('Limite de requisições do Mercado Pago atingido.');
  }
}

/** Executa uma operação na Orders API com timeout e sem expor credenciais. */
export async function consultarOrdersPix(
  rota: string,
  metodo: 'GET' | 'POST',
  chave?: string,
  dados?: object,
): Promise<OrderPix> {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if (!token) throw new Error('Access Token do Mercado Pago indisponível.');
  const base = new URL(
    process.env.MERCADO_PAGO_BASE_URL || 'https://api.mercadopago.com',
  );
  if (base.origin !== 'https://api.mercadopago.com') {
    throw new Error('Origem do Mercado Pago inválida.');
  }
  const resposta = await fetch(new URL(`/v1/orders${rota}`, base), {
    method: metodo,
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(chave ? { 'X-Idempotency-Key': chave } : {}),
    },
    body: dados ? JSON.stringify(dados) : undefined,
    signal: AbortSignal.timeout(8_000),
  });
  if (resposta.status === 429) {
    const retryAfter = resposta.headers.get('retry-after');
    const segundos =
      retryAfter && /^\d+$/.test(retryAfter)
        ? Number(retryAfter)
        : (Date.parse(retryAfter ?? '') - Date.now()) / 1_000;
    throw new MercadoPagoRateLimit(
      Number.isFinite(segundos) ? Math.max(15, Math.ceil(segundos)) : 60,
    );
  }
  if (!resposta.ok)
    throw new Error(`Falha na Orders API (HTTP ${resposta.status}).`);
  const order = (await resposta.json()) as OrderPix;
  if (
    !order ||
    typeof order.id !== 'string' ||
    !order.id ||
    typeof order.status !== 'string'
  ) {
    throw new Error('Resposta inválida da Orders API.');
  }
  return order;
}

/** Verifica referência, valor e identidade antes de interpretar o estado financeiro. */
export function validarOrderPix(
  order: OrderPix,
  referencia: string,
  valor: string,
  id?: string,
) {
  const pagamento = order.transactions?.payments?.[0];
  if (
    (id && order.id !== id) ||
    order.external_reference !== referencia ||
    order.total_amount !== valor ||
    (pagamento &&
      (order.transactions?.payments?.length !== 1 ||
        pagamento.amount !== valor ||
        pagamento.payment_method?.id !== 'pix' ||
        pagamento.payment_method.type !== 'bank_transfer'))
  ) {
    throw new Error('A Order diverge da tentativa Pix registrada.');
  }
  const confirmada =
    order.status === 'processed' &&
    order.status_detail === 'accredited' &&
    pagamento?.status === 'processed' &&
    pagamento.status_detail === 'accredited';
  const status = confirmada
    ? 'CONFIRMADA'
    : order.status === 'expired' ||
        (order.status === 'canceled' && order.status_detail === 'expired')
      ? 'EXPIRADA'
      : order.status === 'canceled'
        ? 'CANCELADA'
        : order.status === 'failed'
          ? 'REJEITADA'
          : 'PENDENTE';
  return { status, metodo: pagamento?.payment_method };
}
