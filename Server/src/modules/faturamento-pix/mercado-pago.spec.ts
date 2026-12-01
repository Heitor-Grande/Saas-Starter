import {
  statusReembolsoPix,
  validarOrderPix,
  type OrderPix,
} from './mercado-pago';

const order: OrderPix = {
  id: 'ORD01',
  external_reference: 'mensalidade',
  total_amount: '49.90',
  status: 'processed',
  status_detail: 'accredited',
  transactions: {
    payments: [
      {
        amount: '49.90',
        status: 'processed',
        status_detail: 'accredited',
        payment_method: { id: 'pix', type: 'bank_transfer' },
      },
    ],
  },
};

describe('Confirmação Pix via Orders', () => {
  it('distingue reembolso total, parcial e pagamento creditado', () => {
    expect(
      statusReembolsoPix({
        ...order,
        status: 'refunded',
        status_detail: 'refunded',
      }),
    ).toBe('REEMBOLSADO');
    expect(
      statusReembolsoPix({ ...order, status_detail: 'partially_refunded' }),
    ).toBe('PARCIAL');
    expect(statusReembolsoPix(order)).toBeNull();
  });
  it('confirma apenas a Order e o pagamento creditados', () => {
    expect(validarOrderPix(order, 'mensalidade', '49.90', 'ORD01').status).toBe(
      'CONFIRMADA',
    );
    expect(
      validarOrderPix(
        { ...order, transactions: undefined },
        'mensalidade',
        '49.90',
      ).status,
    ).toBe('PENDENTE');
  });

  it('rejeita referência, valor ou Order ID divergentes', () => {
    expect(() => validarOrderPix(order, 'outra', '49.90')).toThrow();
    expect(() => validarOrderPix(order, 'mensalidade', '50.00')).toThrow();
    expect(() =>
      validarOrderPix(order, 'mensalidade', '49.90', 'OUTRA'),
    ).toThrow();
  });

  it('distingue cancelamento e expiração confirmados pelo provedor', () => {
    const cancelada = {
      ...order,
      status: 'canceled',
      status_detail: 'canceled',
    };
    expect(validarOrderPix(cancelada, 'mensalidade', '49.90').status).toBe(
      'CANCELADA',
    );
    expect(
      validarOrderPix(
        { ...cancelada, status_detail: 'expired' },
        'mensalidade',
        '49.90',
      ).status,
    ).toBe('EXPIRADA');
  });
});
