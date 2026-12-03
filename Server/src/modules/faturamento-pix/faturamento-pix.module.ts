import { Injectable, Logger, Module } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';
import { avisarMensalidadesPix } from './avisar-mensalidades';
import { dataCivilSaoPaulo } from './calendario';
import { gerarMensalidadesPix } from './gerar-mensalidades';
import { PagamentoPixController } from './pagamento-pix.controller';
import { MercadoPagoWebhookController } from './mercado-pago-webhook.controller';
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

  /** Gera mensalidades, processa avisos pendentes e agenda o próximo ciclo. */
  private async executar(): Promise<void> {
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
    try {
      const falhas = await avisarMensalidadesPix();
      if (falhas > 0)
        this.logger.warn(`Avisos Pix com falha de envio: ${falhas}.`);
    } catch {
      this.logger.error('Falha ao processar os avisos de mensalidades Pix.');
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
  providers: [AgendamentoFaturamentoPix, PagamentoPixService],
})
export class FaturamentoPixModule {}
