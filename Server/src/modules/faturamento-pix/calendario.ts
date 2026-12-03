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
