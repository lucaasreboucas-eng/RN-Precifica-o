import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Plus,
  Search,
  Edit2,
  Trash2,
  Building2,
  Hash,
  User,
  Printer,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/Alert';
import type { Orcamento } from '../../types/orcamento';
import { OrcamentoFormView } from './OrcamentoFormView';
import { formatCurrencyBRL } from '../../utils/pricingEngine';
import { getSupabaseClient, clearLegacyLocalStorageData } from '../../lib/supabase';
import { generateResumoOrcamentoPdf } from '../../utils/orcamentoPdfGenerator';
import { OrcamentoPdfModal } from './OrcamentoPdfModal';

const FALLBACK_DEFAULT_PARAMS = {
  margemLucroPercent: 30,
  impostoFaturamentoPercent: 6,
  taxaAdministrativaPercent: 5,
  comissaoVendedorPercent: 3,
  issPercent: 2,
  antecipacaoPercent: 1.5,
};

const mapOrcamentoRow = (row: any): Orcamento => {
  const rawParams =
    row?.parametros && typeof row.parametros === 'object'
      ? { ...row.parametros }
      : { ...FALLBACK_DEFAULT_PARAMS };

  const createdByEmail = rawParams._createdByEmail || undefined;
  const createdByUserId = rawParams._createdByUserId || undefined;
  const valorFinalComDesconto =
    typeof rawParams._valorFinalComDesconto === 'number'
      ? rawParams._valorFinalComDesconto
      : undefined;

  delete rawParams._createdByEmail;
  delete rawParams._createdByUserId;
  delete rawParams._valorFinalComDesconto;

  return {
    id: String(row.id),
    osNumber: String(row.os_number || ''),
    clientName: String(row.client_name || ''),
    date: String(row.date || ''),
    responsavel: String(row.responsavel || ''),
    createdByEmail,
    createdByUserId,
    status: row.status || 'Pendente',
    parametros: rawParams,
    itens: Array.isArray(row.itens) ? row.itens : [],
    totalValue: Number(row.total_value) || 0,
    valorFinalComDesconto,
    custoTotal: Number(row.custo_total) || 0,
    base: Number(row.base) || 0,
  };
};

export const OrcamentosView: React.FC = () => {
  const [orcamentos, setOrcamentos] = useState<Orcamento[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'form'>('list');
  const [selectedOrcamento, setSelectedOrcamento] = useState<Orcamento | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [deletingOrcamento, setDeletingOrcamento] = useState<Orcamento | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modal de Impressão do PDF do Resumo Final
  const [printPdfData, setPrintPdfData] = useState<{
    url: string;
    filename: string;
    orc: Orcamento;
  } | null>(null);

  const handlePrintOrcamento = (orc: Orcamento) => {
    const result = generateResumoOrcamentoPdf(orc);
    setPrintPdfData({ url: result.url, filename: result.filename, orc });
  };

  const loadOrcamentos = useCallback(async () => {
    try {
      clearLegacyLocalStorageData();
      const client = await getSupabaseClient();

      if (client) {
        const { data, error } = await client
          .from('orcamentos')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          const mappedRemote = data
            .filter((row: any) => row && row.id && !['orc-1', 'orc-2', 'orc-3'].includes(row.id))
            .map(mapOrcamentoRow);
          setOrcamentos((prev) =>
            JSON.stringify(prev) !== JSON.stringify(mappedRemote) ? mappedRemote : prev
          );
          setIsLoading(false);
          return;
        }
      }

      // Offline/unconfigured fallback only when Supabase is unavailable
      const res = await fetch('/api/store', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.orcamentos)) {
          setOrcamentos(data.orcamentos);
        }
      }
    } catch (err) {
      console.error('Erro ao carregar orçamentos:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadOrcamentos();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('orcamentos-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orcamentos' }, () => {
          loadOrcamentos();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadOrcamentos();
    }, 4000);

    const onFocus = () => {
      loadOrcamentos();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      if (activeClient && channel) {
        activeClient.removeChannel(channel);
      }
    };
  }, [loadOrcamentos]);

  const handleOpenCreate = () => {
    setErrorMessage(null);
    setSelectedOrcamento(null);
    setViewMode('form');
  };

  const handleOpenEdit = (orc: Orcamento) => {
    setErrorMessage(null);
    setSelectedOrcamento(orc);
    setViewMode('form');
  };

  const handleSaveOrcamento = async (savedOrc: Orcamento): Promise<boolean> => {
    setErrorMessage(null);
    const client = await getSupabaseClient();

    if (client) {
      const now = new Date().toISOString();
      const { data, error } = await client
        .from('orcamentos')
        .upsert(
          {
            id: savedOrc.id,
            os_number: savedOrc.osNumber,
            client_name: savedOrc.clientName,
            date: savedOrc.date,
            responsavel: savedOrc.responsavel,
            status: savedOrc.status,
            parametros: {
              ...savedOrc.parametros,
              _createdByEmail: savedOrc.createdByEmail,
              _createdByUserId: savedOrc.createdByUserId,
              _valorFinalComDesconto:
                savedOrc.valorFinalComDesconto !== undefined
                  ? savedOrc.valorFinalComDesconto
                  : null,
            },
            itens: savedOrc.itens,
            total_value: savedOrc.totalValue,
            custo_total: savedOrc.custoTotal || 0,
            base: savedOrc.base || 0,
            updated_at: now,
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (error) {
        setErrorMessage(`Erro ao salvar orçamento no Supabase: ${error.message}`);
        return false;
      }

      const persisted = data ? mapOrcamentoRow(data) : savedOrc;
      setOrcamentos((prev) => {
        const exists = prev.some((it) => it.id === persisted.id);
        return exists
          ? prev.map((it) => (it.id === persisted.id ? persisted : it))
          : [persisted, ...prev];
      });
    } else {
      await fetch('/api/store/orcamentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orcamento: savedOrc }),
      }).catch(() => {});

      setOrcamentos((prev) => {
        const exists = prev.some((it) => it.id === savedOrc.id);
        return exists
          ? prev.map((it) => (it.id === savedOrc.id ? savedOrc : it))
          : [savedOrc, ...prev];
      });
    }

    setViewMode('list');
    setSelectedOrcamento(null);
    setFeedbackMessage(
      `Orçamento ${savedOrc.osNumber} para ${savedOrc.clientName} salvo com sucesso!`
    );
    setTimeout(() => setFeedbackMessage(null), 4000);
    return true;
  };

  const handleDelete = async () => {
    if (!deletingOrcamento || isDeleting) return;
    const idToDelete = deletingOrcamento.id;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const { error } = await client.from('orcamentos').delete().eq('id', idToDelete);
        if (error) {
          setErrorMessage(`Erro ao excluir orçamento no Supabase: ${error.message}`);
          setDeletingOrcamento(null);
          return;
        }
      } else {
        await fetch(`/api/store/orcamentos/${encodeURIComponent(idToDelete)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: idToDelete }),
        }).catch(() => {});
      }

      setOrcamentos((prev) => prev.filter((item) => item.id !== idToDelete));
      setDeletingOrcamento(null);
      setFeedbackMessage('Orçamento excluído com sucesso.');
      setTimeout(() => setFeedbackMessage(null), 3000);
    } finally {
      setIsDeleting(false);
    }
  };

  if (viewMode === 'form') {
    return (
      <OrcamentoFormView
        initialOrcamento={selectedOrcamento}
        onSave={handleSaveOrcamento}
        saveErrorExternal={errorMessage}
        onCancel={() => {
          setErrorMessage(null);
          setViewMode('list');
          setSelectedOrcamento(null);
        }}
      />
    );
  }

  // Regra de visibilidade: Todos os orçamentos do sistema acessíveis em qualquer dispositivo
  const visibleOrcamentos = orcamentos;

  const filteredOrcamentos = visibleOrcamentos.filter((orc) => {
    const term = searchTerm.toLowerCase();
    return (
      orc.osNumber.toLowerCase().includes(term) ||
      orc.clientName.toLowerCase().includes(term) ||
      (orc.responsavel && orc.responsavel.toLowerCase().includes(term))
    );
  });

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <FileText className="w-5 h-5" />
            </div>
            <span>Orçamentos</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Histórico completo de orçamentos e acompanhamento de propostas de serviços.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={handleOpenCreate}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Novo Orçamento
        </Button>
      </div>

      {feedbackMessage && (
        <Alert type="success" onClose={() => setFeedbackMessage(null)}>
          {feedbackMessage}
        </Alert>
      )}

      {errorMessage && (
        <Alert type="error" onClose={() => setErrorMessage(null)}>
          {errorMessage}
        </Alert>
      )}

      {/* Barra de Busca */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar por número da OS ou nome do cliente..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all shadow-xs"
          />
        </div>
      </div>

      {/* Tabela de Histórico de Orçamentos */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base sm:text-lg text-slate-900">
              Histórico de Orçamentos Realizados
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {filteredOrcamentos.length} registro(s)
            </span>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 sm:px-6">Número da OS</th>
                  <th className="py-3.5 px-4 sm:px-6">Nome do Cliente</th>
                  <th className="py-3.5 px-4 sm:px-6">Responsável</th>
                  <th className="py-3.5 px-4 sm:px-6">Valor do Orçamento</th>
                  <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading && filteredOrcamentos.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Carregando orçamentos do banco de dados...
                    </td>
                  </tr>
                ) : filteredOrcamentos.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Nenhum orçamento encontrado. Clique em "Novo Orçamento".
                    </td>
                  </tr>
                ) : (
                  filteredOrcamentos.map((orc) => (
                    <tr
                      key={orc.id}
                      className="hover:bg-slate-50/80 transition-colors group"
                    >
                      {/* Número da OS */}
                      <td className="py-3.5 px-4 sm:px-6 font-mono font-bold text-slate-900 flex items-center gap-2">
                        <span className="w-6 h-6 rounded bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                          <Hash className="w-3.5 h-3.5" />
                        </span>
                        <span>{orc.osNumber}</span>
                      </td>

                      {/* Nome do Cliente */}
                      <td className="py-3.5 px-4 sm:px-6 text-slate-800 font-medium">
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[280px] sm:max-w-none">
                            {orc.clientName}
                          </span>
                        </div>
                      </td>

                      {/* Responsável */}
                      <td className="py-3.5 px-4 sm:px-6 text-slate-700 font-medium">
                        <div className="flex items-center gap-2">
                          <User className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[200px] sm:max-w-none">
                            {orc.responsavel || 'Não informado'}
                          </span>
                        </div>
                      </td>

                      {/* Valor do Orçamento */}
                      <td className="py-3.5 px-4 sm:px-6 font-mono">
                        {orc.valorFinalComDesconto !== undefined ? (
                          <div className="space-y-0.5">
                            <span className="text-xs text-slate-400 line-through block font-normal">
                              {formatCurrencyBRL(orc.totalValue)}
                            </span>
                            <span className="font-bold text-emerald-700 block">
                              {formatCurrencyBRL(orc.valorFinalComDesconto)}
                            </span>
                          </div>
                        ) : (
                          <span className="font-semibold text-emerald-700">
                            {formatCurrencyBRL(orc.totalValue)}
                          </span>
                        )}
                      </td>

                      {/* Botões de Ação */}
                      <td className="py-3.5 px-4 sm:px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePrintOrcamento(orc)}
                            className="p-1.5 rounded-lg text-amber-700 hover:text-amber-900 hover:bg-amber-50 transition-colors flex items-center gap-1 text-xs"
                            title="Imprimir resumo do orçamento em PDF"
                            aria-label="Imprimir resumo do orçamento em PDF"
                          >
                            <Printer className="w-4 h-4" />
                            <span className="hidden md:inline font-medium">Imprimir</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEdit(orc)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                            title="Editar orçamento"
                            aria-label="Editar orçamento"
                          >
                            <Edit2 className="w-4 h-4" />
                            <span className="hidden md:inline font-medium">Editar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeletingOrcamento(orc)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Excluir orçamento"
                            aria-label="Excluir orçamento"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Modal Confirmar Exclusão */}
      <Modal
        isOpen={Boolean(deletingOrcamento)}
        onClose={() => !isDeleting && setDeletingOrcamento(null)}
        title="Excluir Orçamento"
        description="Confirmar a exclusão do orçamento."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Deseja realmente excluir o orçamento{' '}
            <strong className="text-amber-700 font-mono">
              {deletingOrcamento?.osNumber}
            </strong>{' '}
            do cliente{' '}
            <strong className="text-slate-900">
              {deletingOrcamento?.clientName}
            </strong>
            ? Esta ação é irreversível.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeletingOrcamento(null)}
              disabled={isDeleting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDelete}
              isLoading={isDeleting}
            >
              Excluir
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de Visualização e Impressão do PDF do Resumo Final */}
      <OrcamentoPdfModal
        isOpen={Boolean(printPdfData)}
        onClose={() => setPrintPdfData(null)}
        pdfUrl={printPdfData?.url || null}
        filename={printPdfData?.filename || ''}
        osNumber={printPdfData?.orc.osNumber}
        clientName={printPdfData?.orc.clientName}
      />
    </div>
  );
};
