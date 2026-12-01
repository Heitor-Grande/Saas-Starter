export type LoginRequestDto = {
  email: string;
  senha: string;
};

export type LoginResponseDto = {
  token: string;
  direcionarParaPagamentos: boolean;
};

export type LoginUsuarioDto = {
  id: number;
  email: string;
  organizacaoid: number;
  ativo: boolean;
  senhahash: string;
  status_pagamento: 'PAGO' | 'PENDENTE' | 'ATRASADO';
};
