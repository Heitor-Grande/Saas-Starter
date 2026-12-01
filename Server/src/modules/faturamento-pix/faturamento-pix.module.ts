import { Injectable, Logger, Module } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';
import { dataCivilSaoPaulo } from './calendario';
import { gerarMensalidadesPix } from './gerar-mensalidades';
import { PagamentoPixController } from './pagamento-pix.controller';
import { PagamentoPixService } from './pagamento-pix.service';

const INTERVALO_VERIFICACAO_FILA_MS = 5_000;

@Injectable()
class AgendamentoFaturamentoPix
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AgendamentoFaturamentoPix.name);
  private timer?: ReturnType<typeof setTimeout>;
  private timerPagamentos?: ReturnType<typeof setTimeout>;
  private timerReembolsos?: ReturnType<typeof setTimeout>;
  private encerrado = false;

  constructor(private readonly pagamentos: PagamentoPixService) {}

  /** Inicia a verificação imediatamente para recuperar competências elegíveis. */
  onApplicationBootstrap(): void {
    void this.executar();
    void this.verificarPagamentos();
    void this.verificarReembolsos();
  }

  /** Cancela o próximo ciclo ao encerrar a aplicação. */
  onModuleDestroy(): void {
    this.encerrado = true;
    clearTimeout(this.timer);
    clearTimeout(this.timerPagamentos);
    clearTimeout(this.timerReembolsos);
  }

  /** Sincroniza periodicamente reembolsos de Pix confirmados sem sobrepor ciclos. */
  private async verificarReembolsos(): Promise<void> {
    try {
      await this.pagamentos.sincronizarReembolsos();
    } catch {
      this.logger.error('Falha ao sincronizar reembolsos Pix.');
    } finally {
      if (!this.encerrado) {
        this.timerReembolsos = setTimeout(
          () => void this.verificarReembolsos(),
          INTERVALO_VERIFICACAO_FILA_MS,
        );
        this.timerReembolsos.unref();
      }
    }
  }

  /** Procura tentativas prontas para consulta e evita sobreposição no processo. */
  private async verificarPagamentos(): Promise<void> {
    try {
      await this.pagamentos.verificarPendencias();
    } catch {
      this.logger.error('Falha ao consultar a fila de pagamentos Pix.');
    } finally {
      if (!this.encerrado) {
        this.timerPagamentos = setTimeout(
          () => void this.verificarPagamentos(),
          INTERVALO_VERIFICACAO_FILA_MS,
        );
        this.timerPagamentos.unref();
      }
    }
  }

  /** Gera mensalidades com exclusão entre instâncias e agenda o próximo ciclo após terminar. */
  private async executar(): Promise<void> {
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
    } finally {
      if (!this.encerrado) {
        this.timer = setTimeout(() => void this.executar(), 60_000);
        this.timer.unref();
      }
    }
  }
}

@Module({
  controllers: [PagamentoPixController],
  providers: [AgendamentoFaturamentoPix, PagamentoPixService],
})
export class FaturamentoPixModule {}
