import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Receipt,
  Plus,
  Search,
  Calendar,
  CreditCard,
  Building2,
  Wrench,
  Edit2,
  Trash2,
  FilterX,
  FileSpreadsheet,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/Alert';
import type { RmrLancamento, RmrStoreData } from '../../types/rmr';
import { getSupabaseClient } from '../../lib/supabase';
import {
  EMPTY_RMR_DATA,
  fetchLatestRmrData,
  persistRmrData,
} from '../../utils/rmrStorage';

const getTodayYMD = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatDateBR = (ymd: string): string => {
  if (!ymd) return '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
};

const formatCurrencyBR = (value: number): string => {
  const num = Number.isFinite(value) ? value : 0;
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
};

const parseCurrencyInput = (raw: string): number => {
  const cleaned = raw.replace(/[R$\s]/g, '').trim();
  if (!cleaned) return NaN;

  if (cleaned.includes(',') && cleaned.includes('.')) {
    return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
  }
  if (cleaned.includes(',')) {
    return parseFloat(cleaned.replace(',', '.'));
  }
  return parseFloat(cleaned);
};

export const RmrLancamentosView: React.FC = () => {
  const [rmrData, setRmrData] = useState<RmrStoreData>(EMPTY_RMR_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filtros
  const [filterCliente, setFilterCliente] = useState('');
  const [filterDataInicio, setFilterDataInicio] = useState('');
  const [filterDataFim, setFilterDataFim] = useState('');

  // Modal Novo / Editar Lançamento
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingLancamento, setEditingLancamento] = useState<RmrLancamento | null>(null);
  const [clienteId, setClienteId] = useState('');
  const [data, setData] = useState(getTodayYMD);
  const [valorFaturamento, setValorFaturamento] = useState('');
  const [tipoServicoId, setTipoServicoId] = useState('');
  const [formErrors, setFormErrors] = useState<{
    clienteId?: string;
    data?: string;
    valorFaturamento?: string;
    tipoServicoId?: string;
    general?: string;
  }>({});

  // Modal Excluir
  const [deletingLancamento, setDeletingLancamento] = useState<RmrLancamento | null>(null);

  const showFeedback = (msg: string) => {
    setFeedbackMessage(msg);
    setTimeout(() => setFeedbackMessage(null), 4000);
  };

  const loadRmrData = useCallback(async () => {
    try {
      const latest = await fetchLatestRmrData();
      setRmrData((prev) =>
        JSON.stringify(prev) !== JSON.stringify(latest) ? latest : prev
      );
    } catch (err) {
      console.error('Erro ao carregar lançamentos RMR:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadRmrData();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('rmr-lancamentos-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          loadRmrData();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadRmrData();
    }, 5000);

    const onFocus = () => {
      loadRmrData();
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
  }, [loadRmrData]);

  // Mapas para exibir sempre os nomes atualizados do cadastro
  const cartoesMap = useMemo(
    () => new Map(rmrData.cartoes.map((c) => [c.id, c.nome])),
    [rmrData.cartoes]
  );
  const orgaosMap = useMemo(
    () => new Map(rmrData.orgaos.map((o) => [o.id, o.nome])),
    [rmrData.orgaos]
  );
  const servicosMap = useMemo(
    () => new Map(rmrData.tiposServicos.map((s) => [s.id, s.nome])),
    [rmrData.tiposServicos]
  );
  const clientesMap = useMemo(
    () => new Map(rmrData.clientes.map((c) => [c.id, c])),
    [rmrData.clientes]
  );

  const sortedClientes = useMemo(
    () => [...rmrData.clientes].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [rmrData.clientes]
  );

  const sortedServicos = useMemo(
    () => [...rmrData.tiposServicos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [rmrData.tiposServicos]
  );

  const selectedCliente = useMemo(
    () => (clienteId ? clientesMap.get(clienteId) || null : null),
    [clienteId, clientesMap]
  );

  const autoTipoCartao = useMemo(() => {
    if (selectedCliente) {
      return cartoesMap.get(selectedCliente.tipoCartaoId) || selectedCliente.tipoCartaoNome || '-';
    }
    if (editingLancamento && clienteId === editingLancamento.clienteId) {
      return (
        cartoesMap.get(editingLancamento.tipoCartaoId) || editingLancamento.tipoCartaoNome || '-'
      );
    }
    return '';
  }, [selectedCliente, cartoesMap, editingLancamento, clienteId]);

  const autoOrgao = useMemo(() => {
    if (selectedCliente) {
      return orgaosMap.get(selectedCliente.orgaoId) || selectedCliente.orgaoNome || '-';
    }
    if (editingLancamento && clienteId === editingLancamento.clienteId) {
      return orgaosMap.get(editingLancamento.orgaoId) || editingLancamento.orgaoNome || '-';
    }
    return '';
  }, [selectedCliente, orgaosMap, editingLancamento, clienteId]);

  const resolveLancamentoDisplay = useCallback(
    (lanc: RmrLancamento) => {
      const cli = clientesMap.get(lanc.clienteId);
      const tipoCartaoId = cli?.tipoCartaoId || lanc.tipoCartaoId;
      const orgaoId = cli?.orgaoId || lanc.orgaoId;

      return {
        ...lanc,
        clienteNome: cli?.nome || lanc.clienteNome || '-',
        tipoCartaoNome:
          cartoesMap.get(tipoCartaoId) || cli?.tipoCartaoNome || lanc.tipoCartaoNome || '-',
        orgaoNome: orgaosMap.get(orgaoId) || cli?.orgaoNome || lanc.orgaoNome || '-',
        tipoServicoNome: servicosMap.get(lanc.tipoServicoId) || lanc.tipoServicoNome || '-',
      };
    },
    [clientesMap, cartoesMap, orgaosMap, servicosMap]
  );

  const hasActiveFilters = Boolean(
    filterCliente.trim() || filterDataInicio || filterDataFim
  );

  const clearFilters = () => {
    setFilterCliente('');
    setFilterDataInicio('');
    setFilterDataFim('');
  };

  // Lista filtrada e estritamente em ordem cronológica (data crescente)
  const filteredLancamentos = useMemo(() => {
    const query = filterCliente.trim().toLowerCase();

    return rmrData.lancamentos
      .map(resolveLancamentoDisplay)
      .filter((lanc) => {
        if (query && !lanc.clienteNome.toLowerCase().includes(query)) {
          return false;
        }
        if (filterDataInicio && lanc.data < filterDataInicio) {
          return false;
        }
        if (filterDataFim && lanc.data > filterDataFim) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dateCmp = a.data.localeCompare(b.data);
        if (dateCmp !== 0) return dateCmp;
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [
    rmrData.lancamentos,
    resolveLancamentoDisplay,
    filterCliente,
    filterDataInicio,
    filterDataFim,
  ]);

  const totalFaturamento = useMemo(
    () =>
      filteredLancamentos.reduce(
        (sum, item) => sum + (Number.isFinite(item.valorFaturamento) ? item.valorFaturamento : 0),
        0
      ),
    [filteredLancamentos]
  );

  const openCreateModal = () => {
    void loadRmrData();
    setEditingLancamento(null);
    setClienteId('');
    setData(getTodayYMD());
    setValorFaturamento('');
    setTipoServicoId('');
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const openEditModal = (lanc: RmrLancamento) => {
    void loadRmrData();
    setEditingLancamento(lanc);
    setClienteId(lanc.clienteId);
    setData(lanc.data);
    setValorFaturamento(
      Number.isFinite(lanc.valorFaturamento)
        ? lanc.valorFaturamento.toFixed(2).replace('.', ',')
        : ''
    );
    setTipoServicoId(lanc.tipoServicoId);
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const handleSaveLancamento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const errors: typeof formErrors = {};
    const parsedValor = parseCurrencyInput(valorFaturamento);

    if (!clienteId) {
      errors.clienteId = 'Selecione o cliente.';
    }
    if (!data) {
      errors.data = 'Informe a data do lançamento.';
    }
    if (!Number.isFinite(parsedValor) || parsedValor <= 0) {
      errors.valorFaturamento = 'Informe um valor de faturamento válido maior que zero.';
    }
    if (!tipoServicoId) {
      errors.tipoServicoId = 'Selecione o tipo de serviço.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors({
        ...errors,
        general: 'Preencha todos os campos obrigatórios antes de salvar.',
      });
      return;
    }

    setIsSaving(true);
    setFormErrors({});
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const matchedCliente = current.clientes.find((c) => c.id === clienteId);
      const matchedServico = current.tiposServicos.find((s) => s.id === tipoServicoId);

      if (!matchedCliente) {
        setFormErrors({ clienteId: 'Cliente não encontrado no cadastro. Selecione novamente.' });
        return;
      }
      if (!matchedServico) {
        setFormErrors({
          tipoServicoId: 'Tipo de serviço não encontrado no cadastro. Selecione novamente.',
        });
        return;
      }

      const resolvedCartaoNome =
        current.cartoes.find((c) => c.id === matchedCliente.tipoCartaoId)?.nome ||
        matchedCliente.tipoCartaoNome;
      const resolvedOrgaoNome =
        current.orgaos.find((o) => o.id === matchedCliente.orgaoId)?.nome ||
        matchedCliente.orgaoNome;

      const now = new Date().toISOString();
      const roundedValor = Math.round(parsedValor * 100) / 100;

      const lancamentoToSave: RmrLancamento = editingLancamento
        ? {
            ...editingLancamento,
            data,
            clienteId: matchedCliente.id,
            clienteNome: matchedCliente.nome,
            tipoCartaoId: matchedCliente.tipoCartaoId,
            tipoCartaoNome: resolvedCartaoNome,
            orgaoId: matchedCliente.orgaoId,
            orgaoNome: resolvedOrgaoNome,
            tipoServicoId: matchedServico.id,
            tipoServicoNome: matchedServico.nome,
            valorFaturamento: roundedValor,
            updatedAt: now,
          }
        : {
            id: `lanc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            data,
            clienteId: matchedCliente.id,
            clienteNome: matchedCliente.nome,
            tipoCartaoId: matchedCliente.tipoCartaoId,
            tipoCartaoNome: resolvedCartaoNome,
            orgaoId: matchedCliente.orgaoId,
            orgaoNome: resolvedOrgaoNome,
            tipoServicoId: matchedServico.id,
            tipoServicoNome: matchedServico.nome,
            valorFaturamento: roundedValor,
            createdAt: now,
            updatedAt: now,
          };

      const nextLancamentos = editingLancamento
        ? current.lancamentos.map((l) =>
            l.id === editingLancamento.id ? lancamentoToSave : l
          )
        : [...current.lancamentos, lancamentoToSave];

      const nextData: RmrStoreData = {
        ...current,
        lancamentos: nextLancamentos,
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setIsFormModalOpen(false);
      setEditingLancamento(null);
      showFeedback(
        editingLancamento
          ? 'Lançamento atualizado com sucesso!'
          : 'Lançamento registrado com sucesso!'
      );
    } catch (err: any) {
      setFormErrors({
        general: `Erro ao salvar lançamento: ${err?.message || 'Tente novamente.'}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingLancamento || isDeleting) return;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const nextData: RmrStoreData = {
        ...current,
        lancamentos: current.lancamentos.filter((l) => l.id !== deletingLancamento.id),
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setDeletingLancamento(null);
      showFeedback('Lançamento excluído com sucesso.');
    } catch (err: any) {
      setErrorMessage(`Erro ao excluir lançamento: ${err?.message || 'Tente novamente.'}`);
      setDeletingLancamento(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportExcel = () => {
    if (filteredLancamentos.length === 0) {
      setErrorMessage('Não há lançamentos na tabela para exportar.');
      return;
    }

    const header = [
      'Data',
      'Cliente',
      'Tipo de Cartão',
      'Órgão',
      'Tipo de Serviço',
      'Valor do Faturamento',
    ];

    const rows = filteredLancamentos.map((lanc) => [
      formatDateBR(lanc.data),
      lanc.clienteNome,
      lanc.tipoCartaoNome,
      lanc.orgaoNome,
      lanc.tipoServicoNome,
      Number(lanc.valorFaturamento.toFixed(2)),
    ]);

    const totalRow = [
      'TOTAL',
      `${filteredLancamentos.length} lançamento(s)`,
      '',
      '',
      '',
      Number(totalFaturamento.toFixed(2)),
    ];

    const sheetData = [header, ...rows, totalRow];
    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);

    // Formata coluna de valor como moeda BRL
    for (let r = 1; r <= rows.length + 1; r++) {
      const cellAddress = XLSX.utils.encode_cell({ r, c: 5 });
      if (worksheet[cellAddress]) {
        worksheet[cellAddress].t = 'n';
        worksheet[cellAddress].z = 'R$ #,##0.00';
      }
    }

    worksheet['!cols'] = [
      { wch: 13 }, // Data
      { wch: 30 }, // Cliente
      { wch: 20 }, // Tipo de Cartão
      { wch: 24 }, // Órgão
      { wch: 24 }, // Tipo de Serviço
      { wch: 20 }, // Valor do Faturamento
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Lançamentos RMR');

    const dateSuffix =
      filterDataInicio && filterDataFim
        ? `${filterDataInicio}_a_${filterDataFim}`
        : getTodayYMD();

    XLSX.writeFile(workbook, `rmr-lancamentos-${dateSuffix}.xlsx`);
    showFeedback('Planilha Excel exportada com sucesso!');
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header com Exportar Excel e + Novo Lançamento */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <Receipt className="w-5 h-5" />
            </div>
            <span>Lançamentos</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            RMR · Registros de faturamento em ordem cronológica.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            leftIcon={<FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
            className="border-emerald-300 text-emerald-700 bg-white hover:bg-emerald-50 hover:text-emerald-800"
          >
            Exportar Excel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={openCreateModal}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Novo Lançamento
          </Button>
        </div>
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

      {/* Filtros: Nome do Cliente e Data */}
      <Card variant="glass">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Nome do Cliente
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Pesquisar lançamento pelo nome do cliente..."
                  value={filterCliente}
                  onChange={(e) => setFilterCliente(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-300 rounded-lg text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Data Inicial
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={filterDataInicio}
                  onChange={(e) => setFilterDataInicio(e.target.value)}
                  className="w-full h-9 pl-8 pr-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Data Final
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={filterDataFim}
                  onChange={(e) => setFilterDataFim(e.target.value)}
                  className="w-full h-9 pl-8 pr-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="lg:col-span-1 flex items-center">
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  title="Limpar filtros"
                  className="w-full h-9 text-xs text-slate-600 hover:text-slate-900 border border-slate-200 px-2"
                >
                  <FilterX className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabela de Lançamentos em Ordem Cronológica */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base sm:text-lg text-slate-900">
              Tabela de Lançamentos
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {filteredLancamentos.length} registro(s)
            </span>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 sm:px-5 whitespace-nowrap">Data</th>
                  <th className="py-3.5 px-4 sm:px-5">Cliente</th>
                  <th className="py-3.5 px-4 sm:px-5">Tipo de Cartão</th>
                  <th className="py-3.5 px-4 sm:px-5">Órgão</th>
                  <th className="py-3.5 px-4 sm:px-5">Tipo de Serviço</th>
                  <th className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                    Valor do Faturamento
                  </th>
                  <th className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading && rmrData.lancamentos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Carregando lançamentos do banco de dados...
                    </td>
                  </tr>
                ) : filteredLancamentos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      {hasActiveFilters
                        ? 'Nenhum lançamento encontrado para os filtros aplicados.'
                        : 'Nenhum lançamento registrado. Clique em "+ Novo Lançamento".'}
                    </td>
                  </tr>
                ) : (
                  filteredLancamentos.map((lanc) => (
                    <tr key={lanc.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 sm:px-5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {formatDateBR(lanc.data)}
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 font-semibold text-slate-900">
                        {lanc.clienteNome}
                      </td>
                      <td className="py-3.5 px-4 sm:px-5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium whitespace-nowrap">
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          <span>{lanc.tipoCartaoNome}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 text-slate-700 font-medium">
                        <div className="inline-flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{lanc.orgaoNome}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 text-slate-700">
                        <div className="inline-flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{lanc.tipoServicoNome}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBR(lanc.valorFaturamento)}
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(lanc)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                            title="Editar lançamento"
                            aria-label="Editar lançamento"
                          >
                            <Edit2 className="w-4 h-4" />
                            <span className="hidden md:inline font-medium">Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingLancamento(lanc)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                            title="Excluir lançamento"
                            aria-label="Excluir lançamento"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span className="hidden md:inline font-medium">Excluir</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredLancamentos.length > 0 && (
                <tfoot className="bg-slate-50 border-t-2 border-slate-200">
                  <tr>
                    <td
                      colSpan={5}
                      className="py-3.5 px-4 sm:px-5 text-xs font-bold uppercase tracking-wider text-slate-700 text-right"
                    >
                      Total do Faturamento ({filteredLancamentos.length} lançamento
                      {filteredLancamentos.length > 1 ? 's' : ''})
                    </td>
                    <td className="py-3.5 px-4 sm:px-5 text-right font-mono font-bold text-sm text-amber-800 whitespace-nowrap">
                      {formatCurrencyBR(totalFaturamento)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Modal Novo / Editar Lançamento */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => !isSaving && setIsFormModalOpen(false)}
        title={editingLancamento ? 'Editar Lançamento' : 'Novo Lançamento'}
        description={
          editingLancamento
            ? 'Altere os dados do lançamento selecionado.'
            : 'Selecione o cliente para preencher automaticamente o tipo de cartão e o órgão.'
        }
        maxWidth="lg"
      >
        <form onSubmit={handleSaveLancamento} className="space-y-4" noValidate>
          {formErrors.general && (
            <Alert
              type="error"
              onClose={() => setFormErrors((prev) => ({ ...prev, general: undefined }))}
            >
              {formErrors.general}
            </Alert>
          )}

          {/* Cliente */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nome do Cliente <span className="text-red-500">*</span>
            </label>
            <select
              value={clienteId}
              onChange={(e) => {
                setClienteId(e.target.value);
                if (formErrors.clienteId) {
                  setFormErrors((prev) => ({
                    ...prev,
                    clienteId: undefined,
                    general: undefined,
                  }));
                }
              }}
              className={`w-full h-11 px-3 rounded-lg bg-white border text-sm text-slate-900 focus:outline-none focus:ring-2 transition-colors ${
                formErrors.clienteId
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-amber-500/20'
              }`}
              required
            >
              <option value="">Selecione o cliente cadastrado...</option>
              {sortedClientes.map((cli) => (
                <option key={cli.id} value={cli.id}>
                  {cli.nome}
                </option>
              ))}
            </select>
            {formErrors.clienteId && (
              <p className="mt-1 text-xs text-red-600">{formErrors.clienteId}</p>
            )}
            {sortedClientes.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Nenhum cliente cadastrado ainda. Cadastre clientes em RMR &gt; Cadastro.
              </p>
            )}
          </div>

          {/* Campos preenchidos automaticamente pelo cadastro do cliente */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Tipo de Cartão (automático)
              </label>
              <div className="h-11 px-3 rounded-lg bg-slate-100 border border-slate-200 flex items-center gap-2 text-sm text-slate-800">
                <CreditCard className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="truncate font-medium">
                  {autoTipoCartao || 'Selecione um cliente'}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Órgão (automático)
              </label>
              <div className="h-11 px-3 rounded-lg bg-slate-100 border border-slate-200 flex items-center gap-2 text-sm text-slate-800">
                <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="truncate font-medium">
                  {autoOrgao || 'Selecione um cliente'}
                </span>
              </div>
            </div>
          </div>

          {/* Data e Valor do Faturamento */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Data"
              type="date"
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                if (formErrors.data) {
                  setFormErrors((prev) => ({ ...prev, data: undefined, general: undefined }));
                }
              }}
              error={formErrors.data}
              required
            />

            <Input
              label="Valor do Faturamento (R$)"
              type="text"
              inputMode="decimal"
              placeholder="Ex: 1.250,00"
              value={valorFaturamento}
              onChange={(e) => {
                setValorFaturamento(e.target.value);
                if (formErrors.valorFaturamento) {
                  setFormErrors((prev) => ({
                    ...prev,
                    valorFaturamento: undefined,
                    general: undefined,
                  }));
                }
              }}
              error={formErrors.valorFaturamento}
              required
            />
          </div>

          {/* Tipo de Serviço */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tipo de Serviço <span className="text-red-500">*</span>
            </label>
            <select
              value={tipoServicoId}
              onChange={(e) => {
                setTipoServicoId(e.target.value);
                if (formErrors.tipoServicoId) {
                  setFormErrors((prev) => ({
                    ...prev,
                    tipoServicoId: undefined,
                    general: undefined,
                  }));
                }
              }}
              className={`w-full h-11 px-3 rounded-lg bg-white border text-sm text-slate-900 focus:outline-none focus:ring-2 transition-colors ${
                formErrors.tipoServicoId
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-amber-500/20'
              }`}
              required
            >
              <option value="">Selecione o tipo de serviço...</option>
              {sortedServicos.map((serv) => (
                <option key={serv.id} value={serv.id}>
                  {serv.nome}
                </option>
              ))}
            </select>
            {formErrors.tipoServicoId && (
              <p className="mt-1 text-xs text-red-600">{formErrors.tipoServicoId}</p>
            )}
            {sortedServicos.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Nenhum tipo de serviço cadastrado ainda. Cadastre em RMR &gt; Cadastro.
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsFormModalOpen(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Confirmar Exclusão */}
      <Modal
        isOpen={Boolean(deletingLancamento)}
        onClose={() => !isDeleting && setDeletingLancamento(null)}
        title="Excluir Lançamento"
        description="Confirmar a exclusão do lançamento selecionado."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Deseja realmente excluir o lançamento de{' '}
            <strong className="text-slate-900">
              {deletingLancamento
                ? resolveLancamentoDisplay(deletingLancamento).clienteNome
                : ''}
            </strong>{' '}
            do dia{' '}
            <strong className="font-mono text-slate-900">
              {deletingLancamento ? formatDateBR(deletingLancamento.data) : ''}
            </strong>{' '}
            no valor de{' '}
            <strong className="font-mono text-slate-900">
              {deletingLancamento
                ? formatCurrencyBR(deletingLancamento.valorFaturamento)
                : ''}
            </strong>
            ? Esta ação é irreversível.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeletingLancamento(null)}
              disabled={isDeleting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleConfirmDelete}
              isLoading={isDeleting}
            >
              Excluir
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
