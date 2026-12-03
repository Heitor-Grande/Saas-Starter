import {
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  SetMetadata,
} from '@nestjs/common';
import { PERMISSAO_NECESSARIA_KEY } from '../../guards/permissao/permissao.guard';
import type { JwtAuthenticatedRequest } from '../../middleware/jwt-auth/jwt-auth.middleware';
import { createApiResponse } from '../../util/api-response/api-response';
import { PagamentoPixService } from './pagamento-pix.service';
import { PERMITE_REGULARIZACAO_PIX } from './acesso-pagamentos.guard';
import { ADMIN_PAGAMENTOS } from './acesso-pagamentos';

@Controller('pagamentos')
@SetMetadata(PERMITE_REGULARIZACAO_PIX, true)
@SetMetadata(PERMISSAO_NECESSARIA_KEY, ADMIN_PAGAMENTOS)
export class PagamentoPixController {
  constructor(private readonly pagamentos: PagamentoPixService) {}

  /** Consulta o histórico Pix da organização indicada pelo JWT. */
  @Get()
  async listar(@Req() request: JwtAuthenticatedRequest) {
    const dados = await this.pagamentos.listar(
      request.jwtPayload.organizacaoid,
    );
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
