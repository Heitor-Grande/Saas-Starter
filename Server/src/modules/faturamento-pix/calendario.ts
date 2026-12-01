const formatoSaoPaulo = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Converte o instante informado em uma data civil ISO de São Paulo. */
export function dataCivilSaoPaulo(data: Date): string {
  const partes = formatoSaoPaulo.formatToParts(data);
  return ['year', 'month', 'day']
    .map((tipo) => partes.find(({ type }) => type === tipo)?.value)
    .join('-');
}

/** Calcula a primeira competência e suas datas civis para um cadastro ou para a implantação. */
export function calendarioMensalidade(
  data: Date,
  origem: 'cadastro' | 'implantacao',
): {
  competencia: string;
  geracao: string;
  vencimento: string;
  bloqueio: string;
} {
  const [ano, mes, dia] = dataCivilSaoPaulo(data).split('-').map(Number);
  const proximoMes = dia >= (origem === 'cadastro' ? 21 : 22);
  const referencia = new Date(Date.UTC(ano, mes - 1 + Number(proximoMes), 1));
  const competencia = referencia.toISOString().slice(0, 7);
  const diaGeracao = proximoMes ? 10 : Math.max(10, dia);
  return {
    competencia,
    geracao: `${competencia}-${diaGeracao}`,
    vencimento: `${competencia}-21`,
    bloqueio: `${competencia}-22`,
  };
}
