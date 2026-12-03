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

/** Retorna a primeira competência Pix (AAAA-MM) conforme a data civil do cadastro. */
export function primeiraCompetenciaPix(data: Date): string {
  const [ano, mes, dia] = dataCivilSaoPaulo(data).split('-').map(Number);
  const proximoMes = dia >= 21;
  const referencia = new Date(Date.UTC(ano, mes - 1 + Number(proximoMes), 1));
  return referencia.toISOString().slice(0, 7);
}
