import {
  BadRequestException,
  Body,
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
import { AssinaturaCreditoService } from './assinatura-credito.service';
import { PagamentoPixService } from './pagamento-pix.service';

@Controller('webhooks/mercado-pago')
export class MercadoPagoWebhookController {
  private readonly logger = new Logger(MercadoPagoWebhookController.name);

  /** Injeta os serviços que conciliam Orders Pix e assinaturas de cartão. */
  constructor(
    private readonly pagamentos: PagamentoPixService,
    private readonly assinaturas: AssinaturaCreditoService,
  ) {}

  /** Valida a assinatura do evento e concilia o recurso identificado na URL. */
  @Post()
  @HttpCode(HttpStatus.OK)
  async receber(
    @Headers('x-signature') assinatura: unknown,
    @Headers('x-request-id') requestId: unknown,
    @Query('data.id') id: unknown,
    @Query('type') tipoQuery: unknown,
    @Body('type') tipoCorpo: unknown,
  ) {
    const chave = process.env.MERCADO_PAGO_WEBHOOK_KEY;
    if (!chave?.trim())
      throw new ServiceUnavailableException(
        'Webhook do Mercado Pago indisponível.',
      );
    const tipo = tipoQuery ?? tipoCorpo;
    const formato =
      tipo === 'order'
        ? /^ORD[A-Z0-9]+$/i
        : tipo === 'subscription_preapproval'
          ? /^[a-f0-9]{32}$/i
          : tipo === 'subscription_authorized_payment'
            ? /^\d{1,24}$/
            : null;
    if (!formato || typeof id !== 'string' || !formato.test(id)) {
      this.logger.warn(
        'Webhook do Mercado Pago recebido com tipo ou identificador inválido.',
      );
      throw new BadRequestException('Identificação da notificação inválida.');
    }
    if (!assinaturaValida(assinatura, requestId, id, chave)) {
      this.logger.warn(
        'Webhook do Mercado Pago recebido com assinatura inválida.',
      );
      throw new UnauthorizedException('Assinatura do webhook inválida.');
    }

    try {
      if (tipo === 'order') await this.pagamentos.receberNotificacao(id);
      else if (tipo === 'subscription_preapproval')
        await this.assinaturas.receberNotificacaoAssinatura(id);
      else await this.assinaturas.receberFatura(id);
    } catch {
      this.logger.error(
        `Falha ao processar notificação ${String(tipo)} do Mercado Pago.`,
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
  id: string,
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
  return [id, id.toLowerCase()].some((id) => {
    const manifesto = `id:${id};request-id:${requestId};ts:${timestamp};`;
    const esperado = createHmac('sha256', chave).update(manifesto).digest();
    return timingSafeEqual(esperado, recebido);
  });
}
