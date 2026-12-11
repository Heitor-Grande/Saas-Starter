import { Injectable, Logger, Module } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';
import { avisarMensalidadesPix } from './avisar-mensalidades';
import { atualizarAtrasos } from './atualizar-atrasos';
import { dataCivilSaoPaulo } from './calendario';
import { gerarMensalidadesPix } from './gerar-mensalidades';
import { PagamentoPixController } from './pagamento-pix.controller';
import { MercadoPagoWebhookController } from './mercado-pago-webhook.controller';
import { AssinaturaCreditoService } from './assinatura-credito.service';
import { PagamentoPixService } from './pagamento-pix.service';

@Injectable()
class AgendamentoFaturamentoPix
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AgendamentoFaturamentoPix.name);
  private timer?: ReturnType<typeof setTimeout>;
  private encerrado = false;

  /** Inicia a verificação imediatamente para recuperar competências elegíveis. */
  onApplicationBootstrap(): void {
    void this.executar();
  }

  /** Cancela o próximo ciclo ao encerrar a aplicação. */
  onModuleDestroy(): void {
    this.encerrado = true;
    clearTimeout(this.timer);
  }

  /** Gera mensalidades, verifica atrasos, processa avisos e agenda o próximo ciclo. */
  private async executar(): Promise<void> {
    this.logger.log('Iniciando faturamento Pix.');
    let intervaloSegundos = 60;
    try {
      const { rows } = await postgresPool.query<{
        intervalo_faturamento_pix_segundos: number;
      }>(
        'SELECT intervalo_faturamento_pix_segundos FROM configuracao_global WHERE id = 1',
      );
      intervaloSegundos =
        rows[0]?.intervalo_faturamento_pix_segundos ?? intervaloSegundos;
    } catch {
      this.logger.warn(
        'Intervalo do faturamento Pix indisponível. Usando 60 segundos neste ciclo.',
      );
    }
    try {
      const total = await executarEmTransacao(async (client) => {
        const { rows } = await client.query<{ adquirido: boolean }>(
          'SELECT pg_try_advisory_xact_lock($1, $2) AS adquirido',
          [10421, 1],
        );
        if (!rows[0]?.adquirido) return 0;
        return gerarMensalidadesPix(client, dataCivilSaoPaulo(new Date()));
      });
      if (total > 0) this.logger.log(`Mensalidades Pix geradas: ${total}.`);
    } catch {
      this.logger.error(
        'Falha ao gerar mensalidades Pix. A rotina será tentada novamente.',
      );
    }
    const hoje = dataCivilSaoPaulo(new Date());
    for (const metodo of ['PIX', 'CREDITO'] as const) {
      try {
        const total = await executarEmTransacao((client) =>
          atualizarAtrasos(client, hoje, metodo),
        );
        if (total > 0)
          this.logger.log(
            `Organizações marcadas em atraso (${metodo}): ${total}.`,
          );
      } catch {
        this.logger.error(
          `Falha ao atualizar organizações com mensalidades em atraso (${metodo}).`,
        );
      }
    }
    try {
      const falhas = await avisarMensalidadesPix();
      if (falhas > 0)
        this.logger.warn(`Avisos Pix com falha de envio: ${falhas}.`);
    } catch {
      this.logger.error('Falha ao processar os avisos de mensalidades Pix.');
    } finally {
      this.logger.log('Finalizado faturamento Pix.');
      if (!this.encerrado) {
        this.timer = setTimeout(
          () => void this.executar(),
          intervaloSegundos * 1_000,
        );
        this.timer.unref();
      }
    }
  }
}

@Injectable()
class AgendamentoAtualizacaoPix
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AgendamentoAtualizacaoPix.name);
  private timer?: ReturnType<typeof setTimeout>;
  private encerrado = false;

  /** Injeta a conciliação das Orders Pix já emitidas. */
  constructor(private readonly pagamentos: PagamentoPixService) {}

  /** Inicia a atualização sem depender da tela de pagamentos. */
  onApplicationBootstrap(): void {
    void this.executar();
  }

  /** Cancela o próximo ciclo ao encerrar o backend. */
  onModuleDestroy(): void {
    this.encerrado = true;
    clearTimeout(this.timer);
  }

  /** Reconsulta Orders pendentes e agenda o próximo ciclo no intervalo configurado. */
  private async executar(): Promise<void> {
    this.logger.log('Iniciando atualização Pix.');
    let intervaloSegundos = 5;
    try {
      const { rows } = await postgresPool.query<{
        intervalo_atualizacao_pix_segundos: number;
      }>(
        'SELECT intervalo_atualizacao_pix_segundos FROM configuracao_global WHERE id = 1',
      );
      intervaloSegundos =
        rows[0]?.intervalo_atualizacao_pix_segundos ?? intervaloSegundos;
    } catch {
      this.logger.warn(
        'Intervalo de atualização Pix indisponível. Usando 5 segundos neste ciclo.',
      );
    }
    try {
      await this.pagamentos.atualizarPendentes();
    } catch {
      this.logger.error('Falha na atualização dos pagamentos Pix.');
    } finally {
      this.logger.log('Finalizada atualização Pix.');
      if (!this.encerrado) {
        this.timer = setTimeout(
          () => void this.executar(),
          intervaloSegundos * 1_000,
        );
        this.timer.unref();
      }
    }
  }
}

@Injectable()
class AgendamentoAtivacaoCredito
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AgendamentoAtivacaoCredito.name);
  private timer?: ReturnType<typeof setTimeout>;
  private encerrado = false;

  /** Injeta o serviço que concilia os pagamentos de ativação. */
  constructor(private readonly assinaturas: AssinaturaCreditoService) {}

  /** Reconsulta mensalidades pendentes ao iniciar o backend. */
  onApplicationBootstrap(): void {
    void this.executar();
  }

  /** Impede novos ciclos após o encerramento do backend. */
  onModuleDestroy(): void {
    this.encerrado = true;
    clearTimeout(this.timer);
  }

  /** Concilia ativações sem depender da tela de pagamentos e agenda o próximo ciclo. */
  private async executar(): Promise<void> {
    let intervaloSegundos = 60;
    try {
      const {
        rows: [configuracao],
      } = await postgresPool.query<{
        intervalo_conciliacao_credito_segundos: number;
      }>(
        'SELECT intervalo_conciliacao_credito_segundos FROM configuracao_global WHERE id = 1',
      );
      intervaloSegundos = Math.min(
        configuracao?.intervalo_conciliacao_credito_segundos ??
          intervaloSegundos,
        240,
      );
    } catch {
      this.logger.warn(
        'Intervalo da conciliação de crédito indisponível. Usando 60 segundos neste ciclo.',
      );
    }
    try {
      await this.assinaturas.conciliarAtivacoesPendentes();
    } catch {
      this.logger.warn(
        'Não foi possível consultar as ativações de crédito pendentes.',
      );
    } finally {
      if (!this.encerrado) {
        this.timer = setTimeout(
          () => void this.executar(),
          intervaloSegundos * 1_000,
        );
        this.timer.unref();
      }
    }
  }
}

@Module({
  controllers: [PagamentoPixController, MercadoPagoWebhookController],
  providers: [
    AgendamentoFaturamentoPix,
    AgendamentoAtualizacaoPix,
    AgendamentoAtivacaoCredito,
    PagamentoPixService,
    AssinaturaCreditoService,
  ],
})
export class FaturamentoPixModule {}
