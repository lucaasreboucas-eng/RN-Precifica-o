import type {
  RmrTipoCartao,
  RmrOrgao,
  RmrTipoServico,
  RmrCliente,
  RmrLancamento,
  RmrRecebimento,
  RmrStoreData,
} from '../types/rmr';
import { getSupabaseClient, RMR_DATA_PROFILE_ID } from '../lib/supabase';

export const EMPTY_RMR_DATA: RmrStoreData = {
  cartoes: [],
  orgaos: [],
  tiposServicos: [],
  clientes: [],
  lancamentos: [],
  recebimentos: [],
};

export const sanitizeRmrData = (raw: any): RmrStoreData => {
  const cartoes: RmrTipoCartao[] = Array.isArray(raw?.cartoes)
    ? raw.cartoes
        .filter((item: any) => item && item.id && typeof item.nome === 'string')
        .map((item: any) => ({
          id: String(item.id),
          nome: String(item.nome).trim(),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  const orgaos: RmrOrgao[] = Array.isArray(raw?.orgaos)
    ? raw.orgaos
        .filter((item: any) => item && item.id && typeof item.nome === 'string')
        .map((item: any) => ({
          id: String(item.id),
          nome: String(item.nome).trim(),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  const tiposServicos: RmrTipoServico[] = Array.isArray(raw?.tiposServicos)
    ? raw.tiposServicos
        .filter((item: any) => item && item.id && typeof item.nome === 'string')
        .map((item: any) => ({
          id: String(item.id),
          nome: String(item.nome).trim(),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  const clientes: RmrCliente[] = Array.isArray(raw?.clientes)
    ? raw.clientes
        .filter((item: any) => item && item.id && typeof item.nome === 'string')
        .map((item: any) => ({
          id: String(item.id),
          nome: String(item.nome).trim(),
          tipoCartaoId: String(item.tipoCartaoId || ''),
          tipoCartaoNome: String(item.tipoCartaoNome || ''),
          orgaoId: String(item.orgaoId || ''),
          orgaoNome: String(item.orgaoNome || ''),
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  const lancamentos: RmrLancamento[] = Array.isArray(raw?.lancamentos)
    ? raw.lancamentos
        .filter((item: any) => item && item.id && typeof item.data === 'string')
        .map((item: any) => ({
          id: String(item.id),
          data: String(item.data).trim(),
          clienteId: String(item.clienteId || ''),
          clienteNome: String(item.clienteNome || ''),
          tipoCartaoId: String(item.tipoCartaoId || ''),
          tipoCartaoNome: String(item.tipoCartaoNome || ''),
          orgaoId: String(item.orgaoId || ''),
          orgaoNome: String(item.orgaoNome || ''),
          tipoServicoId: String(item.tipoServicoId || ''),
          tipoServicoNome: String(item.tipoServicoNome || ''),
          valorFaturamento: Number.isFinite(Number(item.valorFaturamento))
            ? Number(item.valorFaturamento)
            : 0,
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  const recebimentos: RmrRecebimento[] = Array.isArray(raw?.recebimentos)
    ? raw.recebimentos
        .filter((item: any) => item && item.id && typeof item.data === 'string')
        .map((item: any) => ({
          id: String(item.id),
          data: String(item.data).trim(),
          valor: Number.isFinite(Number(item.valor)) ? Number(item.valor) : 0,
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || undefined,
        }))
    : [];

  return { cartoes, orgaos, tiposServicos, clientes, lancamentos, recebimentos };
};

export const fetchLatestRmrData = async (): Promise<RmrStoreData> => {
  const client = await getSupabaseClient();
  if (client) {
    const { data, error } = await client
      .from('profiles')
      .select('description')
      .eq('id', RMR_DATA_PROFILE_ID)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    if (data?.description) {
      try {
        return sanitizeRmrData(JSON.parse(data.description));
      } catch {
        return EMPTY_RMR_DATA;
      }
    }
    return EMPTY_RMR_DATA;
  }

  const res = await fetch('/api/store', { cache: 'no-store' });
  if (res.ok) {
    const data = await res.json();
    return sanitizeRmrData(data?.rmrData);
  }
  return EMPTY_RMR_DATA;
};

export const persistRmrData = async (nextData: RmrStoreData): Promise<void> => {
  const client = await getSupabaseClient();
  if (client) {
    const { error } = await client.from('profiles').upsert(
      {
        id: RMR_DATA_PROFILE_ID,
        name: RMR_DATA_PROFILE_ID,
        description: JSON.stringify(nextData),
        permissions: [],
        is_system: true,
      },
      { onConflict: 'id' }
    );

    if (error) {
      throw new Error(error.message);
    }
    return;
  }

  const res = await fetch('/api/store/rmr', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rmrData: nextData }),
  });
  if (!res.ok) {
    throw new Error('Não foi possível salvar os dados.');
  }
};
