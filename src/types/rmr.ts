export interface RmrTipoCartao {
  id: string;
  nome: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrOrgao {
  id: string;
  nome: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrTipoServico {
  id: string;
  nome: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrCliente {
  id: string;
  nome: string;
  tipoCartaoId: string;
  tipoCartaoNome: string;
  orgaoId: string;
  orgaoNome: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrLancamento {
  id: string;
  data: string; // YYYY-MM-DD
  clienteId: string;
  clienteNome: string;
  tipoCartaoId: string;
  tipoCartaoNome: string;
  orgaoId: string;
  orgaoNome: string;
  tipoServicoId: string;
  tipoServicoNome: string;
  valorFaturamento: number;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrRecebimento {
  id: string;
  data: string; // YYYY-MM-DD
  valor: number;
  createdAt: string;
  updatedAt?: string;
}

export interface RmrStoreData {
  cartoes: RmrTipoCartao[];
  orgaos: RmrOrgao[];
  tiposServicos: RmrTipoServico[];
  clientes: RmrCliente[];
  lancamentos: RmrLancamento[];
  recebimentos: RmrRecebimento[];
}
