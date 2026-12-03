/** Indica quando a organização deve permanecer na área de pagamentos. */
export function exigeRegularizacaoPix(status: string): boolean {
  return (
    status === 'PENDENTE' || status === 'ATRASADO' || status === 'ATRASADA'
  );
}

export const ADMIN_PAGAMENTOS = 'AdminPagamentos';
export const MENSAGEM_ORGANIZACAO_INDISPONIVEL =
  'Não é possível acessar sua organização. Contate o responsável.';
