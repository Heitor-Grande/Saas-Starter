import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createApiResponse } from '../../util/api-response/api-response';
import { PagamentoPixService } from './pagamento-pix.service';

@Controller('webhooks/mercado-pago')
export class MercadoPagoWebhookController {
  private readonly logger = new Logger(MercadoPagoWebhookController.name);

  /** Recebe o serviço que aplica o estado oficial das Orders Pix. */
  constructor(private readonly pagamentos: PagamentoPixService) {}

  /** Valida a assinatura do evento e atualiza somente a Order identificada na URL. */
  @Post()
  @HttpCode(HttpStatus.OK)
  async receber(
    @Headers('x-signature') assinatura: unknown,
    @Headers('x-request-id') requestId: unknown,
    @Query('data.id') orderId: unknown,
    @Query('type') tipo: unknown,
  ) {
    const chave = process.env.MERCADO_PAGO_WEBHOOK_KEY;
    if (!chave?.trim())
      throw new ServiceUnavailableException(
        'Webhook do Mercado Pago indisponível.',
      );
    if (
      tipo !== 'order' ||
      typeof orderId !== 'string' ||
      !/^ORD[A-Z0-9]+$/i.test(orderId)
    )
      throw new BadRequestException('Identificação da Order inválida.');
    if (!assinaturaValida(assinatura, requestId, orderId, chave))
      throw new UnauthorizedException('Assinatura do webhook inválida.');

    try {
      await this.pagamentos.receberNotificacao(orderId);
    } catch {
      this.logger.error(
        'Falha ao processar notificação de Order do Mercado Pago.',
      );
      throw new ServiceUnavailableException(
        'Não foi possível processar a notificação.',
      );
    }
    return createApiResponse('Notificação recebida.', HttpStatus.OK, null);
  }
}

/** Compara o HMAC recebido com o manifesto da notificação em tempo constante. */
function assinaturaValida(
  assinatura: unknown,
  requestId: unknown,
  orderId: string,
  chave: string,
): boolean {
  if (
    typeof assinatura !== 'string' ||
    typeof requestId !== 'string' ||
    !requestId
  )
    return false;
  const partes = assinatura.split(',').map((parte) => parte.trim().split('='));
  const timestamps = partes.filter(([campo]) => campo === 'ts');
  const assinaturas = partes.filter(([campo]) => campo === 'v1');
  const timestamp = timestamps[0]?.[1] ?? '';
  const hash = assinaturas[0]?.[1] ?? '';
  if (
    timestamps.length !== 1 ||
    assinaturas.length !== 1 ||
    !/^\d{10}(?:\d{3})?$/.test(timestamp) ||
    !/^[a-f0-9]{64}$/i.test(hash)
  )
    return false;
  const recebido = Buffer.from(hash, 'hex');
  return [orderId, orderId.toLowerCase()].some((id) => {
    const manifesto = `id:${id};request-id:${requestId};ts:${timestamp};`;
    const esperado = createHmac('sha256', chave).update(manifesto).digest();
    return timingSafeEqual(esperado, recebido);
  });
}
