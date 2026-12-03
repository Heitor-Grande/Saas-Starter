import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JwtAuthenticatedRequest } from '../../middleware/jwt-auth/jwt-auth.middleware';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import {
  exigeRegularizacaoPix,
  MENSAGEM_ORGANIZACAO_INDISPONIVEL,
} from './acesso-pagamentos';

export const PERMITE_REGULARIZACAO_PIX = 'permiteRegularizacaoPix';

export type RequisicaoComAcessoPix = JwtAuthenticatedRequest & {
  restritoAPagamentos: boolean;
};

@Injectable()
export class AcessoPagamentosGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  /** Confere a organização atual da sessão e limita áreas privadas durante a pendência Pix. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequisicaoComAcessoPix>();
    if (!request.jwtPayload) return true;

    const { usuarioid, organizacaoid } = request.jwtPayload;
    const { rows } = await postgresPool.query<{
      status_pagamento: string;
    }>(
      `SELECT o.status_pagamento
       FROM usuarios u JOIN organizacoes o ON o.id = u.organizacaoid
       WHERE u.id = $1 AND o.id = $2 AND u.ativo = true`,
      [usuarioid, organizacaoid],
    );
    const organizacao = rows[0];
    if (!organizacao) throw new UnauthorizedException('Sessão inválida.');

    request.restritoAPagamentos = exigeRegularizacaoPix(
      organizacao.status_pagamento,
    );
    const permiteRegularizacao = this.reflector.getAllAndOverride<boolean>(
      PERMITE_REGULARIZACAO_PIX,
      [context.getHandler(), context.getClass()],
    );
    if (request.restritoAPagamentos && !permiteRegularizacao) {
      throw new ForbiddenException(MENSAGEM_ORGANIZACAO_INDISPONIVEL);
    }
    return true;
  }
}
