import { calendarioMensalidade } from './calendario';

describe('Calendário do faturamento Pix', () => {
  it.each([
    ['2026-11-09', 'cadastro', '2026-11', '2026-11-10'],
    ['2026-11-10', 'cadastro', '2026-11', '2026-11-10'],
    ['2026-11-20', 'cadastro', '2026-11', '2026-11-20'],
    ['2026-11-21', 'cadastro', '2026-12', '2026-12-10'],
    ['2026-11-09', 'implantacao', '2026-11', '2026-11-10'],
    ['2026-11-21', 'implantacao', '2026-11', '2026-11-21'],
    ['2026-11-22', 'implantacao', '2026-12', '2026-12-10'],
    ['2026-12-31', 'cadastro', '2027-01', '2027-01-10'],
  ] as const)(
    'calcula as datas para %s na origem %s',
    (data, origem, competencia, geracao) => {
      expect(
        calendarioMensalidade(new Date(`${data}T15:00:00Z`), origem),
      ).toEqual({
        competencia,
        geracao,
        vencimento: `${competencia}-21`,
        bloqueio: `${competencia}-22`,
      });
    },
  );

  it('usa o dia de São Paulo na virada da data UTC', () => {
    const data = new Date('2026-11-21T02:59:59Z');
    expect(calendarioMensalidade(data, 'cadastro').geracao).toBe('2026-11-20');
  });
});
