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

export class ErroOrdersPix extends Error {
  /** Guarda apenas o status HTTP e os códigos de erro retornados pela Orders API. */
  constructor(
    readonly status: number,
    readonly codigos: string[],
  ) {
    super('Falha na Orders API.');
  }
}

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

/** Executa uma operação na Orders API com timeout e sem expor credenciais. */
export async function consultarOrdersPix<T = OrderPix>(
  rota: string,
  metodo: 'GET' | 'POST',
  chave?: string,
  dados?: object,
): Promise<T> {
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
  if (!resposta.ok) {
    const corpo: unknown = await resposta.json().catch(() => null);
    const erros =
      corpo &&
      typeof corpo === 'object' &&
      'errors' in corpo &&
      Array.isArray(corpo.errors)
        ? (corpo.errors as unknown[])
        : [];
    const codigos = erros.slice(0, 5).flatMap((erro) => {
      if (!erro || typeof erro !== 'object' || !('code' in erro)) return [];
      const codigo = erro.code;
      return typeof codigo === 'string' && /^[a-z0-9_]{1,60}$/.test(codigo)
        ? [codigo]
        : [];
    });
    throw new ErroOrdersPix(resposta.status, codigos);
  }
  return (await resposta.json()) as T;
}

/** Confere o formato mínimo das respostas que representam uma Order individual. */
export async function consultarOrder(
  rota: string,
  metodo: 'GET' | 'POST',
  chave?: string,
  dados?: object,
): Promise<OrderPix> {
  const order = await consultarOrdersPix<OrderPix>(rota, metodo, chave, dados);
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
  metodo: 'PIX' | 'CREDITO' = 'PIX',
) {
  const pagamento = order.transactions?.payments?.[0];
  if (
    (id && order.id !== id) ||
    order.external_reference !== referencia ||
    order.total_amount !== valor ||
    (pagamento &&
      (order.transactions?.payments?.length !== 1 ||
        pagamento.amount !== valor ||
        (metodo === 'CREDITO'
          ? pagamento.payment_method?.type !== 'credit_card'
          : pagamento.payment_method?.id !== 'pix' ||
            pagamento.payment_method.type !== 'bank_transfer')))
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
        ((order.status === 'canceled' || order.status === 'failed') &&
          order.status_detail === 'expired')
      ? 'EXPIRADA'
      : order.status === 'canceled'
        ? 'CANCELADA'
        : order.status === 'failed'
          ? 'REJEITADA'
          : 'PENDENTE';
  return { status, metodo: pagamento?.payment_method };
}
