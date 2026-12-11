import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  SetMetadata,
} from '@nestjs/common';
import type { Response } from 'express';
import { PERMISSAO_NECESSARIA_KEY } from '../../guards/permissao/permissao.guard';
import type { JwtAuthenticatedRequest } from '../../middleware/jwt-auth/jwt-auth.middleware';
import { createApiResponse } from '../../util/api-response/api-response';
import { AssinaturaCreditoService } from './assinatura-credito.service';
import { PagamentoPixService } from './pagamento-pix.service';
import { PERMITE_REGULARIZACAO_PIX } from './acesso-pagamentos.guard';
import { ADMIN_PAGAMENTOS } from './acesso-pagamentos';

@Controller('pagamentos')
@SetMetadata(PERMITE_REGULARIZACAO_PIX, true)
@SetMetadata(PERMISSAO_NECESSARIA_KEY, ADMIN_PAGAMENTOS)
export class PagamentoPixController {
  /** Injeta as operações Pix e de assinatura utilizadas na área de pagamentos. */
  constructor(
    private readonly pagamentos: PagamentoPixService,
    private readonly assinaturas: AssinaturaCreditoService,
  ) {}

  /** Cancela a assinatura de crédito da organização identificada pelo JWT. */
  @Post('credito/cancelar')
  async cancelarCredito(
    @Req() request: JwtAuthenticatedRequest,
    @Res() response: Response,
  ) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    try {
      await this.assinaturas.cancelar(organizacaoid, usuarioid);
      return response
        .status(200)
        .json(createApiResponse('Assinatura cancelada.', 200));
    } catch (erro) {
      if (erro instanceof ForbiddenException)
        return response.status(403).json(createApiResponse(erro.message, 403));
      if (erro instanceof ConflictException)
        return response.status(409).json(createApiResponse(erro.message, 409));
      if (erro instanceof ServiceUnavailableException)
        return response.status(503).json(createApiResponse(erro.message, 503));
      return response
        .status(500)
        .json(
          createApiResponse('Não foi possível cancelar a assinatura.', 500),
        );
    }
  }

  /** Solicita a assinatura com um token emitido pelo Mercado Pago para o responsável autenticado. */
  @Post('ativacao/credito')
  async autorizarCredito(
    @Req() request: JwtAuthenticatedRequest,
    @Body('token') token: unknown,
  ) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    await this.assinaturas.autorizar(organizacaoid, usuarioid, token);
    return createApiResponse(
      'Assinatura solicitada. Aguarde a confirmação da primeira mensalidade.',
      HttpStatus.CREATED,
      null,
    );
  }

  /** Concilia a primeira mensalidade no cartão da organização autenticada. */
  @Post('ativacao/credito/conciliar')
  @HttpCode(HttpStatus.OK)
  async conciliarCredito(@Req() request: JwtAuthenticatedRequest) {
    await this.assinaturas.conciliarAtivacao(request.jwtPayload.organizacaoid);
    return createApiResponse(
      'Consulta ao Mercado Pago concluída.',
      HttpStatus.OK,
      null,
    );
  }

  /** Retorna o checkout da assinatura pendente da organização autenticada. */
  @Get('ativacao/credito/checkout')
  async obterCheckoutCredito(@Req() request: JwtAuthenticatedRequest) {
    const url = await this.assinaturas.obterCheckoutPendente(
      request.jwtPayload.organizacaoid,
    );
    return createApiResponse(
      'Endereço de autorização consultado.',
      HttpStatus.OK,
      { url },
    );
  }

  /** Consulta o histórico da organização indicada pelo JWT. */
  @Get()
  async listar(@Req() request: JwtAuthenticatedRequest) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.listar(organizacaoid, usuarioid);
    return createApiResponse('Mensalidades consultadas.', HttpStatus.OK, dados);
  }

  /** Solicita uma tentativa Pix vinculada à mensalidade e à organização autenticada. */
  @Post('ativacao/pix')
  async solicitarAtivacao(@Req() request: JwtAuthenticatedRequest) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.solicitarAtivacao(
      organizacaoid,
      usuarioid,
    );
    return createApiResponse(
      'Solicitação Pix registrada.',
      HttpStatus.CREATED,
      dados,
    );
  }

  /** Encerra a recorrência e transfere as pendências da organização autenticada para Pix. */
  @Post('reativacao/pix')
  async reativarViaPix(@Req() request: JwtAuthenticatedRequest) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    if (await this.pagamentos.prepararTrocaParaPix(organizacaoid, usuarioid)) {
      await this.assinaturas.cancelar(organizacaoid, usuarioid);
    }
    await this.assinaturas.conferirEncerramentoParaTroca(organizacaoid);
    const dados = await this.pagamentos.migrarParaPix(organizacaoid, usuarioid);
    return createApiResponse(
      'Forma de pagamento alterada para Pix.',
      HttpStatus.CREATED,
      dados,
    );
  }

  /** Transfere a cobrança da organização autenticada para cartão de crédito. */
  @Post('troca/credito')
  async migrarParaCredito(@Req() request: JwtAuthenticatedRequest) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.migrarParaCredito(
      organizacaoid,
      usuarioid,
    );
    return createApiResponse(
      'Forma de pagamento alterada para crédito.',
      HttpStatus.CREATED,
      dados,
    );
  }

  /** Paga com cartão uma mensalidade transferida da organização autenticada. */
  @Post(':id/credito')
  async pagarNoCartao(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: JwtAuthenticatedRequest,
    @Body('token') token: unknown,
    @Body('bandeira') bandeira: unknown,
  ) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.pagarNoCartao(
      id,
      organizacaoid,
      usuarioid,
      token,
      bandeira,
    );
    return createApiResponse(
      'Pagamento no cartão solicitado.',
      HttpStatus.CREATED,
      dados,
    );
  }

  /** Verifica o Pix da mensalidade da organização identificada pelo JWT. */
  @Post(':id/pix/verificar')
  @HttpCode(HttpStatus.OK)
  async verificarPix(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: JwtAuthenticatedRequest,
  ) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.verificarPix(
      id,
      organizacaoid,
      usuarioid,
    );
    return createApiResponse('Pagamento Pix verificado.', HttpStatus.OK, dados);
  }

  /** Solicita uma tentativa Pix vinculada à mensalidade e à organização autenticada. */
  @Post(':id/pix')
  async solicitar(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: JwtAuthenticatedRequest,
  ) {
    const { organizacaoid, usuarioid } = request.jwtPayload;
    const dados = await this.pagamentos.solicitar(id, organizacaoid, usuarioid);
    return createApiResponse(
      'Solicitação Pix registrada.',
      HttpStatus.CREATED,
      dados,
    );
  }
}
