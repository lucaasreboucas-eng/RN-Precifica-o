import type { Movimentacao, MovimentacaoItem } from '../types/estoque';

interface MovimentacaoMetaEntry {
  _movMeta: true;
  mecanico?: string;
  quemPegou?: 'vendedor' | 'mecanico' | '';
  tipo?: 'saida' | 'devolucao';
  origemMovimentacaoId?: string;
  observacao?: string;
}

const isMetaEntry = (entry: any): entry is MovimentacaoMetaEntry => {
  return Boolean(entry && typeof entry === 'object' && entry._movMeta === true);
};

export const parseMovimentacaoFromSupabase = (row: any): Movimentacao => {
  const rawItens = Array.isArray(row?.itens) ? row.itens : [];
  const metaEntry = rawItens.find(isMetaEntry);
  const cleanItens: MovimentacaoItem[] = rawItens
    .filter((item: any) => item && !isMetaEntry(item))
    .map((item: any) => ({
      produtoId: String(item.produtoId || ''),
      codigo: String(item.codigo || ''),
      descricao: String(item.descricao || ''),
      quantidade: Number(item.quantidade) || 0,
    }));

  const rawQuemPegou = row?.quem_pegou ?? metaEntry?.quemPegou ?? '';
  const quemPegou: 'vendedor' | 'mecanico' | '' =
    rawQuemPegou === 'vendedor' || rawQuemPegou === 'mecanico' ? rawQuemPegou : '';

  const rawMecanico = row?.mecanico ?? metaEntry?.mecanico ?? '';
  const rawTipo = row?.tipo ?? metaEntry?.tipo ?? 'saida';
  const tipo: 'saida' | 'devolucao' = rawTipo === 'devolucao' ? 'devolucao' : 'saida';
  const rawOrigem = row?.origem_movimentacao_id ?? metaEntry?.origemMovimentacaoId ?? '';
  const rawObs = row?.observacao ?? metaEntry?.observacao ?? '';

  return {
    id: String(row.id),
    dataHora: String(row.data_hora || row.created_at || new Date().toISOString()),
    itens: cleanItens,
    placaVeiculo: String(row.placa_veiculo || ''),
    modeloVeiculo: String(row.modelo_veiculo || ''),
    responsavel: String(row.responsavel || ''),
    mecanico: typeof rawMecanico === 'string' && rawMecanico ? rawMecanico : undefined,
    quemPegou,
    tipo,
    origemMovimentacaoId: typeof rawOrigem === 'string' && rawOrigem ? rawOrigem : undefined,
    observacao: typeof rawObs === 'string' && rawObs ? rawObs : undefined,
    updatedAt: row.updated_at || undefined,
  };
};

export const serializeMovimentacaoForSupabase = (mov: Movimentacao, nowIso: string) => {
  const cleanItens: MovimentacaoItem[] = Array.isArray(mov.itens)
    ? mov.itens.filter((it: any) => it && !isMetaEntry(it))
    : [];

  const isDevolucao = mov.tipo === 'devolucao';
  const hasObs = Boolean(mov.observacao && mov.observacao.trim());
  const hasOrigem = Boolean(mov.origemMovimentacaoId && mov.origemMovimentacaoId.trim());
  const hasMeta = Boolean(
    (mov.mecanico && mov.mecanico.trim()) ||
      mov.quemPegou ||
      isDevolucao ||
      hasObs ||
      hasOrigem
  );

  const itensPayload: Array<MovimentacaoItem | MovimentacaoMetaEntry> = hasMeta
    ? [
        ...cleanItens,
        {
          _movMeta: true,
          mecanico: mov.mecanico?.trim() || '',
          quemPegou: mov.quemPegou || '',
          ...(isDevolucao ? { tipo: 'devolucao' as const } : {}),
          ...(hasOrigem ? { origemMovimentacaoId: mov.origemMovimentacaoId?.trim() } : {}),
          ...(hasObs ? { observacao: mov.observacao?.trim() } : {}),
        },
      ]
    : cleanItens;

  return {
    id: mov.id,
    data_hora: mov.dataHora,
    itens: itensPayload,
    placa_veiculo: mov.placaVeiculo,
    modelo_veiculo: mov.modeloVeiculo,
    responsavel: mov.responsavel,
    updated_at: mov.updatedAt || nowIso,
  };
};
