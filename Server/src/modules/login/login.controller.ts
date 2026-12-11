import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpStatus,
  Post,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { createApiResponse } from '../../util/api-response/api-response';
import type { LoginRequestDto } from './dto/login.dto';
import { LoginService } from './login.service';
import {
  PERMITE_REGULARIZACAO_PIX,
  type RequisicaoComAcessoPix,
} from '../faturamento-pix/acesso-pagamentos.guard';
import {
  ADMIN_PAGAMENTOS,
  MENSAGEM_ORGANIZACAO_INDISPONIVEL,
} from '../faturamento-pix/acesso-pagamentos';
import { verificaPermissaoUsuario } from '../../util/verificaPermissaoUsuario/verificaPermissaoUsuario';

@Controller('login')
export class LoginController {
  /**
   * Recebe o servico responsavel por validar credenciais e gerar JWT.
   * @param loginService Servico de login fornecido pelo NestJS.
   * @returns Uma instancia do controller de login.
   */
  constructor(private readonly loginService: LoginService) {}

  /** Informa as áreas disponíveis para a sessão autenticada. */
  @Get('acesso')
  @SetMetadata(PERMITE_REGULARIZACAO_PIX, true)
  async acesso(@Req() request: RequisicaoComAcessoPix) {
    const podeAcessarPagamentos = await verificaPermissaoUsuario(
      request.jwtPayload.usuarioid,
      ADMIN_PAGAMENTOS,
    );
    if (request.restritoAPagamentos && !podeAcessarPagamentos) {
      throw new ForbiddenException(MENSAGEM_ORGANIZACAO_INDISPONIVEL);
    }
    return createApiResponse('Acesso consultado.', HttpStatus.OK, {
      restritoAPagamentos: request.restritoAPagamentos,
      podeAcessarPagamentos,
    });
  }

  /**
   * Autentica um usuario por e-mail e senha para devolver o token JWT.
   * @param body Credenciais enviadas pelo usuario.
   * @param response Resposta HTTP usada para retornar o resultado padronizado.
   * @returns A resposta HTTP com o token JWT ou o erro encontrado.
   */
  @Post()
  async login(
    @Body() body: LoginRequestDto,
    @Res() response: Response,
  ): Promise<Response> {
    try {
      const login = await this.loginService.login(body);

      return response
        .status(HttpStatus.OK)
        .json(
          createApiResponse(
            'Login realizado com sucesso.',
            HttpStatus.OK,
            login,
          ),
        );
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return response
          .status(HttpStatus.FORBIDDEN)
          .json(createApiResponse(error.message, HttpStatus.FORBIDDEN, null));
      }
      if (error instanceof BadRequestException) {
        return response
          .status(HttpStatus.BAD_REQUEST)
          .json(createApiResponse(error.message, HttpStatus.BAD_REQUEST, null));
      }

      if (error instanceof UnauthorizedException) {
        return response
          .status(HttpStatus.UNAUTHORIZED)
          .json(
            createApiResponse(error.message, HttpStatus.UNAUTHORIZED, null),
          );
      }

      return response
        .status(HttpStatus.INTERNAL_SERVER_ERROR)
        .json(
          createApiResponse(
            'Erro ao realizar login.',
            HttpStatus.INTERNAL_SERVER_ERROR,
            null,
          ),
        );
    }
  }
}
