import { postgresPool } from '../../shared/infrastructure/database/postgres/postgres';
import { carregarSmtp } from '../../util/carregar-smtp/carregar-smtp';
import { executarEmTransacao } from '../../util/executar-em-transacao/executar-em-transacao';

type AvisoMensalidade = {
  email: string;
  competencia: string;
  vencimento: string;
  valor: string;
};

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/** Envia avisos de mensalidades abertas e devolve o número de envios que falharam. */
export async function avisarMensalidadesPix(): Promise<number> {
  const { rows } = await postgresPool.query<{ id: string }>(
    `SELECT m.id FROM mensalidades_pix m
     JOIN organizacoes o ON o.id = m.organizacaoid
     JOIN usuarios u ON u.id = o.usuarioresponsavelid AND u.organizacaoid = o.id
     WHERE m.proximo_aviso_email_em <= now() AND m.quitado_em IS NULL
       AND btrim(u.email) <> ''
     ORDER BY m.proximo_aviso_email_em, m.id LIMIT 20`,
  );
  if (!rows.length) return 0;
  let smtp: ReturnType<typeof carregarSmtp> | undefined;
  let falhas = 0;

  for (const { id } of rows) {
    const aviso = await executarEmTransacao(async (client) => {
      const { rows: avisos } = await client.query<AvisoMensalidade>(
        `SELECT u.email, to_char(m.competencia, 'MM/YYYY') AS competencia,
           to_char(m.vencimento, 'DD/MM/YYYY') AS vencimento, m.valor
         FROM mensalidades_pix m
         JOIN organizacoes o ON o.id = m.organizacaoid
         JOIN usuarios u ON u.id = o.usuarioresponsavelid AND u.organizacaoid = o.id
         WHERE m.id = $1 AND m.proximo_aviso_email_em <= now()
           AND m.quitado_em IS NULL AND btrim(u.email) <> ''
         FOR UPDATE OF m SKIP LOCKED`,
        [id],
      );
      const aviso = avisos[0];
      if (!aviso) return;
      await client.query(
        'UPDATE mensalidades_pix SET proximo_aviso_email_em = NULL WHERE id = $1',
        [id],
      );
      return aviso;
    });
    if (!aviso) continue;
    try {
      const { transporter, from } = await (smtp ??= carregarSmtp());
      await transporter.sendMail({
        from,
        to: aviso.email,
        subject: `Mensalidade Pix em aberto — ${aviso.competencia}`,
        text: `Sua mensalidade de ${aviso.competencia}, no valor de ${moeda.format(Number(aviso.valor))}, está em aberto e vence em ${aviso.vencimento}. Acesse a área Pagamentos da sua organização para pagar via Pix.`,
      });
    } catch {
      falhas++;
    }
  }
  return falhas;
}
