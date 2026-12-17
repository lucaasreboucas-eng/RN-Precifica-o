import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeftRight,
  Plus,
  Search,
  Edit2,
  Trash2,
  Package,
  Car,
  User,
  Calendar,
  Hash,
  X,
  Check,
  FilterX,
  Wrench,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/Alert';
import type { Produto, Movimentacao, MovimentacaoItem } from '../../types/estoque';
import { getSupabaseClient, clearLegacyLocalStorageData } from '../../lib/supabase';
import {
  parseMovimentacaoFromSupabase,
  serializeMovimentacaoForSupabase,
} from '../../utils/movimentacaoMapper';

const formatDateTimeBR = (iso: string): string => {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const getLocalDateYMD = (iso: string): string => {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return '';
  }
};

const normalizePlaca = (placa: string): string =>
  placa.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const formatQuemRetirouMov = (mov: Movimentacao): string => {
  const vendedor = mov.responsavel?.trim();
  const mecanico = mov.mecanico?.trim();
  const partes: string[] = [];

  if (mov.quemPegou === 'vendedor') {
    partes.push(vendedor ? `Retirado por Vendedor (${vendedor})` : 'Retirado por Vendedor');
    if (mecanico) partes.push(`Mecânico: ${mecanico}`);
  } else if (mov.quemPegou === 'mecanico') {
    partes.push(mecanico ? `Retirado por Mecânico (${mecanico})` : 'Retirado por Mecânico');
    if (vendedor) partes.push(`Vendedor: ${vendedor}`);
  } else {
    if (vendedor) partes.push(`Vendedor: ${vendedor}`);
    if (mecanico) partes.push(`Mecânico: ${mecanico}`);
  }

  return partes.length > 0 ? partes.join(' · ') : 'Responsável não informado';
};

interface DuplicateExitRecord {
  movId: string;
  dataHora: string;
  quantidade: number;
  quemRetirou: string;
}

interface DuplicateProductAlert {
  produtoId: string;
  codigo: string;
  descricao: string;
  totalSaido: number;
  totalDevolvido: number;
  saldoEmAberto: number;
  saidasAnteriores: DuplicateExitRecord[];
}

export const MovimentacoesView: React.FC = () => {
  // Movimentações registradas
  const [movimentacoes, setMovimentacoes] = useState<Movimentacao[]>([]);

  // Produtos cadastrados (provenientes da aba Cadastro de Produtos)
  const [produtosCadastrados, setProdutosCadastrados] = useState<Produto[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Navegação lista / cadastro-edição
  const [viewMode, setViewMode] = useState<'list' | 'form'>('list');
  const [editingMov, setEditingMov] = useState<Movimentacao | null>(null);

  // Filtros de pesquisa da tabela
  const [searchTerm, setSearchTerm] = useState('');
  const [filterResponsavel, setFilterResponsavel] = useState('');
  const [filterPlaca, setFilterPlaca] = useState('');
  const [filterDataInicio, setFilterDataInicio] = useState('');
  const [filterDataFim, setFilterDataFim] = useState('');

  // Modal de confirmação de exclusão e estados de mutação
  const [deletingMov, setDeletingMov] = useState<Movimentacao | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Estados do formulário de movimentação
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [showInlineSuggestions, setShowInlineSuggestions] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Produto | null>(null);
  const [itemQuantity, setItemQuantity] = useState<string>('1');
  const [itemError, setItemError] = useState<string | null>(null);
  const [itensMovimentacao, setItensMovimentacao] = useState<MovimentacaoItem[]>([]);

  const [placaVeiculo, setPlacaVeiculo] = useState('');
  const [modeloVeiculo, setModeloVeiculo] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [mecanico, setMecanico] = useState('');
  const [quemPegou, setQuemPegou] = useState<'vendedor' | 'mecanico' | ''>('');
  const [formErrors, setFormErrors] = useState<{
    itens?: string;
    placaVeiculo?: string;
    modeloVeiculo?: string;
    general?: string;
  }>({});

  // Janela (Modal) de Pesquisa de Produtos
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [modalProductSearch, setModalProductSearch] = useState('');
  const [modalSelectedProduct, setModalSelectedProduct] = useState<Produto | null>(null);
  const [modalQuantity, setModalQuantity] = useState<string>('1');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isDuplicateConfirmOpen, setIsDuplicateConfirmOpen] = useState(false);

  // Modal de Registro de Peça Devolvida
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [returnOriginMovId, setReturnOriginMovId] = useState<string>('');
  const [returnItens, setReturnItens] = useState<MovimentacaoItem[]>([]);
  const [returnProductQuery, setReturnProductQuery] = useState('');
  const [returnShowSuggestions, setReturnShowSuggestions] = useState(false);
  const [returnSelectedProduct, setReturnSelectedProduct] = useState<Produto | null>(null);
  const [returnItemQuantity, setReturnItemQuantity] = useState<string>('1');
  const [returnPlaca, setReturnPlaca] = useState('');
  const [returnModelo, setReturnModelo] = useState('');
  const [returnResponsavel, setReturnResponsavel] = useState('');
  const [returnMecanico, setReturnMecanico] = useState('');
  const [returnObservacao, setReturnObservacao] = useState('');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [isSavingReturn, setIsSavingReturn] = useState(false);

  // Carregamento e sincronização autoritativa de movimentações e produtos via Supabase
  const loadData = useCallback(async () => {
    try {
      clearLegacyLocalStorageData();
      const client = await getSupabaseClient();

      if (client) {
        const [
          { data: supProds, error: supProdsError },
          { data: supMovs, error: supMovsError },
        ] = await Promise.all([
          client.from('produtos').select('*').order('created_at', { ascending: false }),
          client.from('movimentacoes').select('*').order('data_hora', { ascending: false }),
        ]);

        if (!supProdsError && Array.isArray(supProds)) {
          const mappedProds: Produto[] = supProds
            .filter((row: any) => row && row.id)
            .map((row: any) => ({
              id: String(row.id),
              codigo: String(row.codigo || ''),
              descricao: String(row.descricao || ''),
              createdAt: row.created_at || new Date().toISOString(),
              updatedAt: row.updated_at || undefined,
            }));

          setProdutosCadastrados((prev) =>
            JSON.stringify(prev) !== JSON.stringify(mappedProds) ? mappedProds : prev
          );
        }

        if (!supMovsError && Array.isArray(supMovs)) {
          const mappedMovs: Movimentacao[] = supMovs
            .filter((row: any) => row && row.id)
            .map(parseMovimentacaoFromSupabase);

          setMovimentacoes((prev) =>
            JSON.stringify(prev) !== JSON.stringify(mappedMovs) ? mappedMovs : prev
          );
        }

        return;
      }

      // Fallback apenas quando Supabase não está configurado
      const res = await fetch('/api/store', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.movimentacoes)) {
          setMovimentacoes(data.movimentacoes);
        }
        if (Array.isArray(data.produtos)) {
          setProdutosCadastrados(data.produtos);
        }
      }
    } catch (err) {
      console.error('Erro ao carregar movimentações:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadData();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('movimentacoes-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'movimentacoes' }, () => {
          loadData();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'produtos' }, () => {
          loadData();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadData();
    }, 4000);

    const onFocus = () => {
      loadData();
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
  }, [loadData]);

  // Recarrega produtos atualizados diretamente do Supabase ao abrir formulário/pesquisa
  const refreshProductsFromDatabase = useCallback(async () => {
    try {
      const client = await getSupabaseClient();
      if (client) {
        const { data: supProds, error } = await client
          .from('produtos')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(supProds)) {
          const mappedProds: Produto[] = supProds
            .filter((row: any) => row && row.id)
            .map((row: any) => ({
              id: String(row.id),
              codigo: String(row.codigo || ''),
              descricao: String(row.descricao || ''),
              createdAt: row.created_at || new Date().toISOString(),
              updatedAt: row.updated_at || undefined,
            }));
          setProdutosCadastrados(mappedProds);
        }
        return;
      }

      const res = await fetch('/api/store', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.produtos)) {
          setProdutosCadastrados(data.produtos);
        }
      }
    } catch {
      // mantém lista em memória em caso de falha transitória
    }
  }, []);

  const resetForm = () => {
    setProductSearchQuery('');
    setShowInlineSuggestions(false);
    setSelectedProduct(null);
    setItemQuantity('1');
    setItemError(null);
    setItensMovimentacao([]);
    setPlacaVeiculo('');
    setModeloVeiculo('');
    setResponsavel('');
    setMecanico('');
    setQuemPegou('');
    setFormErrors({});
    setIsDuplicateConfirmOpen(false);
  };

  const handleOpenCreate = () => {
    void refreshProductsFromDatabase();
    setEditingMov(null);
    resetForm();
    setViewMode('form');
  };

  const handleOpenEdit = (mov: Movimentacao) => {
    void refreshProductsFromDatabase();
    setEditingMov(mov);
    setProductSearchQuery('');
    setShowInlineSuggestions(false);
    setSelectedProduct(null);
    setItemQuantity('1');
    setItemError(null);
    setItensMovimentacao(mov.itens.map((item) => ({ ...item })));
    setPlacaVeiculo(mov.placaVeiculo);
    setModeloVeiculo(mov.modeloVeiculo);
    setResponsavel(mov.responsavel);
    setMecanico(mov.mecanico || '');
    setQuemPegou(mov.quemPegou || '');
    setFormErrors({});
    setIsDuplicateConfirmOpen(false);
    setViewMode('form');
  };

  const handleCancelForm = () => {
    setViewMode('list');
    setEditingMov(null);
    resetForm();
  };

  // Produtos filtrados no campo de pesquisa inline
  const inlineMatchingProducts = useMemo(() => {
    const q = productSearchQuery.trim().toLowerCase();
    if (!q) return produtosCadastrados.slice(0, 8);
    return produtosCadastrados.filter(
      (p) => p.codigo.toLowerCase().includes(q) || p.descricao.toLowerCase().includes(q)
    );
  }, [productSearchQuery, produtosCadastrados]);

  // Produtos filtrados na Janela de Pesquisa de Produtos
  const modalMatchingProducts = useMemo(() => {
    const q = modalProductSearch.trim().toLowerCase();
    if (!q) return produtosCadastrados;
    return produtosCadastrados.filter(
      (p) => p.codigo.toLowerCase().includes(q) || p.descricao.toLowerCase().includes(q)
    );
  }, [modalProductSearch, produtosCadastrados]);

  const isEditingDevolucao = editingMov?.tipo === 'devolucao';

  // Verificação de saldo em aberto (Saídas - Devoluções > 0) para a mesma placa e peça
  const checkDuplicateForProduct = useCallback(
    (prod: { produtoId: string; codigo: string; descricao: string }): DuplicateProductAlert | null => {
      if (isEditingDevolucao) return null;
      const targetPlaca = normalizePlaca(placaVeiculo);
      if (!targetPlaca) return null;

      const targetCodigo = prod.codigo.trim().toUpperCase();
      let totalSaido = 0;
      let totalDevolvido = 0;
      const saidasAnteriores: DuplicateExitRecord[] = [];

      for (const mov of movimentacoes) {
        if (editingMov && mov.id === editingMov.id) continue;
        if (normalizePlaca(mov.placaVeiculo) !== targetPlaca) continue;

        const matchedItems = mov.itens.filter(
          (it) =>
            it.produtoId === prod.produtoId ||
            (targetCodigo !== '' && it.codigo.trim().toUpperCase() === targetCodigo)
        );
        if (matchedItems.length === 0) continue;

        const qtyInMov = matchedItems.reduce(
          (sum, it) => sum + (Number.isFinite(it.quantidade) ? it.quantidade : 0),
          0
        );
        if (qtyInMov <= 0) continue;

        if (mov.tipo === 'devolucao') {
          totalDevolvido += qtyInMov;
        } else {
          totalSaido += qtyInMov;
          saidasAnteriores.push({
            movId: mov.id,
            dataHora: mov.dataHora,
            quantidade: qtyInMov,
            quemRetirou: formatQuemRetirouMov(mov),
          });
        }
      }

      const saldoEmAberto = totalSaido - totalDevolvido;
      if (saldoEmAberto <= 0 || saidasAnteriores.length === 0) return null;

      saidasAnteriores.sort(
        (a, b) => new Date(b.dataHora).getTime() - new Date(a.dataHora).getTime()
      );

      return {
        produtoId: prod.produtoId,
        codigo: prod.codigo,
        descricao: prod.descricao,
        totalSaido,
        totalDevolvido,
        saldoEmAberto,
        saidasAnteriores,
      };
    },
    [isEditingDevolucao, placaVeiculo, movimentacoes, editingMov]
  );

  const selectedProductDuplicateAlert = useMemo(() => {
    if (!selectedProduct) return null;
    return checkDuplicateForProduct({
      produtoId: selectedProduct.id,
      codigo: selectedProduct.codigo,
      descricao: selectedProduct.descricao,
    });
  }, [selectedProduct, checkDuplicateForProduct]);

  const itemsDuplicateAlerts = useMemo(() => {
    const alerts: DuplicateProductAlert[] = [];
    for (const item of itensMovimentacao) {
      const alert = checkDuplicateForProduct(item);
      if (alert) alerts.push(alert);
    }
    return alerts;
  }, [itensMovimentacao, checkDuplicateForProduct]);

  const duplicateAlertByProductId = useMemo(() => {
    const map = new Map<string, DuplicateProductAlert>();
    for (const alert of itemsDuplicateAlerts) {
      map.set(alert.produtoId, alert);
    }
    return map;
  }, [itemsDuplicateAlerts]);

  const addProductItemToList = (prod: Produto, qtyNum: number) => {
    setItensMovimentacao((prev) => {
      const existingIndex = prev.findIndex((it) => it.produtoId === prod.id);
      if (existingIndex >= 0) {
        return prev.map((it, idx) =>
          idx === existingIndex ? { ...it, quantidade: it.quantidade + qtyNum } : it
        );
      }
      return [
        ...prev,
        {
          produtoId: prod.id,
          codigo: prod.codigo,
          descricao: prod.descricao,
          quantidade: qtyNum,
        },
      ];
    });
    setFormErrors((prev) => ({ ...prev, itens: undefined, general: undefined }));
  };

  const handleAddInlineProduct = () => {
    setItemError(null);

    if (!selectedProduct) {
      setItemError(
        'Selecione um produto cadastrado na lista de pesquisa. Produtos não cadastrados não são permitidos.'
      );
      return;
    }

    // Garante que o produto ainda existe na base de cadastrados
    const registered = produtosCadastrados.find((p) => p.id === selectedProduct.id);
    if (!registered) {
      setItemError('Produto não encontrado no Cadastro de Produtos.');
      return;
    }

    const parsedQty = Number(itemQuantity);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setItemError('Informe uma quantidade maior que zero.');
      return;
    }

    addProductItemToList(registered, parsedQty);
    setSelectedProduct(null);
    setProductSearchQuery('');
    setShowInlineSuggestions(false);
    setItemQuantity('1');
  };

  const handleOpenProductSearchModal = () => {
    void refreshProductsFromDatabase();
    setModalProductSearch('');
    setModalSelectedProduct(null);
    setModalQuantity('1');
    setModalError(null);
    setIsProductModalOpen(true);
  };

  const handleModalSelectOnly = (prod: Produto) => {
    setSelectedProduct(prod);
    setProductSearchQuery(`${prod.codigo} - ${prod.descricao}`);
    setShowInlineSuggestions(false);
    setItemError(null);
    setIsProductModalOpen(false);
  };

  const handleModalAddDirectly = () => {
    setModalError(null);
    if (!modalSelectedProduct) {
      setModalError('Selecione um produto da lista.');
      return;
    }
    const parsedQty = Number(modalQuantity);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setModalError('Informe uma quantidade maior que zero.');
      return;
    }
    addProductItemToList(modalSelectedProduct, parsedQty);
    setModalSelectedProduct(null);
    setModalQuantity('1');
    setIsProductModalOpen(false);
  };

  const handleUpdateItemQuantity = (produtoId: string, newVal: string) => {
    const parsed = Number(newVal);
    setItensMovimentacao((prev) =>
      prev.map((it) =>
        it.produtoId === produtoId
          ? { ...it, quantidade: Number.isFinite(parsed) ? parsed : 0 }
          : it
      )
    );
    setFormErrors((prev) => ({ ...prev, itens: undefined, general: undefined }));
  };

  const handleRemoveItem = (produtoId: string) => {
    setItensMovimentacao((prev) => prev.filter((it) => it.produtoId !== produtoId));
  };

  const executeSaveMovimentacao = async () => {
    if (isSaving) return;

    const cleanPlaca = placaVeiculo.trim().toUpperCase();
    const cleanModelo = modeloVeiculo.trim();
    const cleanResponsavel = responsavel.trim();
    const cleanMecanico = mecanico.trim();

    const now = new Date().toISOString();
    const movToSave: Movimentacao = editingMov
      ? {
          ...editingMov,
          itens: itensMovimentacao.map((it) => ({ ...it })),
          placaVeiculo: cleanPlaca,
          modeloVeiculo: cleanModelo,
          responsavel: cleanResponsavel,
          mecanico: cleanMecanico,
          quemPegou,
          updatedAt: now,
        }
      : {
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataHora: now,
          itens: itensMovimentacao.map((it) => ({ ...it })),
          placaVeiculo: cleanPlaca,
          modeloVeiculo: cleanModelo,
          responsavel: cleanResponsavel,
          mecanico: cleanMecanico,
          quemPegou,
          updatedAt: now,
        };

    setIsSaving(true);
    setErrorMessage(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const payload = serializeMovimentacaoForSupabase(movToSave, now);
        const { data, error } = await client
          .from('movimentacoes')
          .upsert(payload, { onConflict: 'id' })
          .select('*')
          .single();

        if (error) {
          setFormErrors({
            general: `Erro ao salvar movimentação no Supabase: ${error.message}`,
          });
          return;
        }

        const persisted = data ? parseMovimentacaoFromSupabase(data) : movToSave;
        setMovimentacoes((prev) => {
          const exists = prev.some((it) => it.id === persisted.id);
          return exists
            ? prev.map((it) => (it.id === persisted.id ? persisted : it))
            : [persisted, ...prev];
        });
      } else {
        await fetch('/api/store/movimentacoes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ movimentacao: movToSave }),
        });

        setMovimentacoes((prev) => {
          const exists = prev.some((it) => it.id === movToSave.id);
          return exists
            ? prev.map((it) => (it.id === movToSave.id ? movToSave : it))
            : [movToSave, ...prev];
        });
      }

      setViewMode('list');
      setEditingMov(null);
      resetForm();
      setFeedbackMessage(
        editingMov
          ? 'Movimentação atualizada com sucesso!'
          : 'Movimentação registrada com sucesso!'
      );
      setTimeout(() => setFeedbackMessage(null), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveMovimentacao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const errors: typeof formErrors = {};
    if (itensMovimentacao.length === 0) {
      errors.itens = 'Adicione pelo menos um produto cadastrado à movimentação.';
    } else if (itensMovimentacao.some((it) => !Number.isFinite(it.quantidade) || it.quantidade <= 0)) {
      errors.itens = 'Todos os produtos devem possuir quantidade maior que zero.';
    }

    const cleanPlaca = placaVeiculo.trim().toUpperCase();
    const cleanModelo = modeloVeiculo.trim();

    if (!cleanPlaca) {
      errors.placaVeiculo = 'Informe a placa do veículo.';
    }
    if (!cleanModelo) {
      errors.modeloVeiculo = 'Informe o modelo do veículo.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors({
        ...errors,
        general: 'Verifique os campos obrigatórios antes de salvar a movimentação.',
      });
      return;
    }

    if (!isEditingDevolucao && itemsDuplicateAlerts.length > 0) {
      setIsDuplicateConfirmOpen(true);
      return;
    }

    await executeSaveMovimentacao();
  };

  const handleConfirmDelete = async () => {
    if (!deletingMov || isDeleting) return;
    const idToDelete = deletingMov.id;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const { error } = await client.from('movimentacoes').delete().eq('id', idToDelete);
        if (error) {
          setErrorMessage(`Erro ao excluir movimentação no Supabase: ${error.message}`);
          setDeletingMov(null);
          return;
        }
      } else {
        await fetch(`/api/store/movimentacoes/${encodeURIComponent(idToDelete)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: idToDelete }),
        });
      }

      setMovimentacoes((prev) => prev.filter((item) => item.id !== idToDelete));
      setDeletingMov(null);

      setFeedbackMessage('Movimentação excluída com sucesso.');
      setTimeout(() => setFeedbackMessage(null), 3000);
    } finally {
      setIsDeleting(false);
    }
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
      filterResponsavel.trim() ||
      filterPlaca.trim() ||
      filterDataInicio ||
      filterDataFim
  );

  const clearAllFilters = () => {
    setSearchTerm('');
    setFilterResponsavel('');
    setFilterPlaca('');
    setFilterDataInicio('');
    setFilterDataFim('');
  };

  // Movimentações de saída disponíveis para vincular devolução
  const saidasDisponiveis = useMemo(
    () => movimentacoes.filter((m) => m.tipo !== 'devolucao'),
    [movimentacoes]
  );

  // Produtos filtrados no modal de peça devolvida
  const returnMatchingProducts = useMemo(() => {
    const q = returnProductQuery.trim().toLowerCase();
    if (!q) return produtosCadastrados.slice(0, 8);
    return produtosCadastrados.filter(
      (p) => p.codigo.toLowerCase().includes(q) || p.descricao.toLowerCase().includes(q)
    );
  }, [returnProductQuery, produtosCadastrados]);

  const handleOpenReturnModal = (originMov?: Movimentacao) => {
    void refreshProductsFromDatabase();
    setReturnError(null);
    setReturnProductQuery('');
    setReturnShowSuggestions(false);
    setReturnSelectedProduct(null);
    setReturnItemQuantity('1');

    if (originMov) {
      setReturnOriginMovId(originMov.id);
      setReturnItens(originMov.itens.map((it) => ({ ...it })));
      setReturnPlaca(originMov.placaVeiculo);
      setReturnModelo(originMov.modeloVeiculo);
      setReturnResponsavel(originMov.responsavel || '');
      setReturnMecanico(originMov.mecanico || '');
      setReturnObservacao('');
    } else {
      setReturnOriginMovId('');
      setReturnItens([]);
      setReturnPlaca('');
      setReturnModelo('');
      setReturnResponsavel('');
      setReturnMecanico('');
      setReturnObservacao('');
    }

    setIsReturnModalOpen(true);
  };

  const handleSelectReturnOrigin = (originId: string) => {
    setReturnOriginMovId(originId);
    setReturnError(null);
    if (!originId) return;
    const found = saidasDisponiveis.find((m) => m.id === originId);
    if (found) {
      setReturnItens(found.itens.map((it) => ({ ...it })));
      setReturnPlaca(found.placaVeiculo);
      setReturnModelo(found.modeloVeiculo);
      setReturnResponsavel(found.responsavel || '');
      setReturnMecanico(found.mecanico || '');
    }
  };

  const handleAddReturnProduct = () => {
    setReturnError(null);
    if (!returnSelectedProduct) {
      setReturnError('Selecione um produto cadastrado na lista para incluir na devolução.');
      return;
    }
    const qty = Number(returnItemQuantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setReturnError('Informe uma quantidade devolvida maior que zero.');
      return;
    }
    setReturnItens((prev) => {
      const idx = prev.findIndex((it) => it.produtoId === returnSelectedProduct.id);
      if (idx >= 0) {
        return prev.map((it, i) =>
          i === idx ? { ...it, quantidade: it.quantidade + qty } : it
        );
      }
      return [
        ...prev,
        {
          produtoId: returnSelectedProduct.id,
          codigo: returnSelectedProduct.codigo,
          descricao: returnSelectedProduct.descricao,
          quantidade: qty,
        },
      ];
    });
    setReturnSelectedProduct(null);
    setReturnProductQuery('');
    setReturnShowSuggestions(false);
    setReturnItemQuantity('1');
  };

  const handleUpdateReturnItemQuantity = (produtoId: string, val: string) => {
    const parsed = Number(val);
    setReturnItens((prev) =>
      prev.map((it) =>
        it.produtoId === produtoId
          ? { ...it, quantidade: Number.isFinite(parsed) ? parsed : 0 }
          : it
      )
    );
    setReturnError(null);
  };

  const handleRemoveReturnItem = (produtoId: string) => {
    setReturnItens((prev) => prev.filter((it) => it.produtoId !== produtoId));
  };

  const handleSaveReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingReturn) return;

    if (returnItens.length === 0) {
      setReturnError('Inclua pelo menos uma peça devolvida para registrar no histórico.');
      return;
    }
    if (returnItens.some((it) => !Number.isFinite(it.quantidade) || it.quantidade <= 0)) {
      setReturnError('Todas as peças devolvidas devem possuir quantidade maior que zero.');
      return;
    }

    const cleanPlaca = returnPlaca.trim().toUpperCase();
    const cleanModelo = returnModelo.trim();
    if (!cleanPlaca) {
      setReturnError('Informe a placa do veículo.');
      return;
    }
    if (!cleanModelo) {
      setReturnError('Informe o modelo do veículo.');
      return;
    }

    const now = new Date().toISOString();
    const devolucaoToSave: Movimentacao = {
      id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dataHora: now,
      itens: returnItens.map((it) => ({ ...it })),
      placaVeiculo: cleanPlaca,
      modeloVeiculo: cleanModelo,
      responsavel: returnResponsavel.trim(),
      mecanico: returnMecanico.trim() || undefined,
      tipo: 'devolucao',
      origemMovimentacaoId: returnOriginMovId || undefined,
      observacao: returnObservacao.trim() || undefined,
      updatedAt: now,
    };

    setIsSavingReturn(true);
    setReturnError(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const payload = serializeMovimentacaoForSupabase(devolucaoToSave, now);
        const { data, error } = await client
          .from('movimentacoes')
          .upsert(payload, { onConflict: 'id' })
          .select('*')
          .single();

        if (error) {
          setReturnError(`Erro ao registrar peça devolvida no Supabase: ${error.message}`);
          return;
        }

        const persisted = data ? parseMovimentacaoFromSupabase(data) : devolucaoToSave;
        setMovimentacoes((prev) => [persisted, ...prev.filter((m) => m.id !== persisted.id)]);
      } else {
        await fetch('/api/store/movimentacoes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ movimentacao: devolucaoToSave }),
        });
        setMovimentacoes((prev) => [
          devolucaoToSave,
          ...prev.filter((m) => m.id !== devolucaoToSave.id),
        ]);
      }

      setIsReturnModalOpen(false);
      setFeedbackMessage('Peça devolvida registrada no histórico e nos relatórios com sucesso!');
      setTimeout(() => setFeedbackMessage(null), 4000);
    } finally {
      setIsSavingReturn(false);
    }
  };

  // Aplicação combinada ou independente de todos os filtros
  const filteredMovimentacoes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const resp = filterResponsavel.trim().toLowerCase();
    const placa = filterPlaca.trim().toLowerCase();

    return movimentacoes.filter((mov) => {
      if (q) {
        const tipoTexto =
          mov.tipo === 'devolucao' ? 'peca devolvida devolucao' : 'saida retirada';
        const matchesGeneral =
          mov.placaVeiculo.toLowerCase().includes(q) ||
          mov.modeloVeiculo.toLowerCase().includes(q) ||
          mov.responsavel.toLowerCase().includes(q) ||
          (mov.mecanico || '').toLowerCase().includes(q) ||
          (mov.observacao || '').toLowerCase().includes(q) ||
          tipoTexto.includes(q) ||
          mov.itens.some(
            (it) =>
              it.codigo.toLowerCase().includes(q) || it.descricao.toLowerCase().includes(q)
          );
        if (!matchesGeneral) return false;
      }

      if (resp && !mov.responsavel.toLowerCase().includes(resp)) {
        return false;
      }

      if (placa && !mov.placaVeiculo.toLowerCase().includes(placa)) {
        return false;
      }

      if (filterDataInicio || filterDataFim) {
        const movYMD = getLocalDateYMD(mov.dataHora);
        if (!movYMD) return false;
        if (filterDataInicio && movYMD < filterDataInicio) return false;
        if (filterDataFim && movYMD > filterDataFim) return false;
      }

      return true;
    });
  }, [
    movimentacoes,
    searchTerm,
    filterResponsavel,
    filterPlaca,
    filterDataInicio,
    filterDataFim,
  ]);

  // =========================================================================
  // TELA DE CADASTRO / EDIÇÃO DE MOVIMENTAÇÃO
  // =========================================================================
  if (viewMode === 'form') {
    return (
      <div className="space-y-6 text-left">
        {/* Header da tela */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                <ArrowLeftRight className="w-5 h-5" />
              </div>
              <span>{editingMov ? 'Editar Movimentação' : 'Nova Movimentação'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {editingMov
                ? 'Atualize os produtos, quantidades ou dados do veículo e responsável.'
                : 'Selecione os produtos cadastrados retirados e informe os dados do veículo e responsável.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveMovimentacao} className="space-y-6" noValidate>
          {formErrors.general && (
            <Alert
              type="error"
              onClose={() => setFormErrors((prev) => ({ ...prev, general: undefined }))}
            >
              {formErrors.general}
            </Alert>
          )}

          {/* 1.1. Identificação dos produtos & 1.2. Inclusão de múltiplos produtos */}
          <Card variant="glass" className="overflow-visible">
            <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50 rounded-t-2xl">
              <CardTitle className="text-base text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-amber-600" />
                <span>1. Identificação dos Produtos</span>
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-5 pt-5">
              {itemError && (
                <Alert type="error" onClose={() => setItemError(null)}>
                  {itemError}
                </Alert>
              )}
              {formErrors.itens && (
                <Alert
                  type="error"
                  onClose={() => setFormErrors((prev) => ({ ...prev, itens: undefined }))}
                >
                  {formErrors.itens}
                </Alert>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                {/* Campo de pesquisa de produto cadastrado */}
                <div className="lg:col-span-7 relative">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Produto <span className="text-red-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Pesquisar produto por código ou descrição..."
                        value={productSearchQuery}
                        onFocus={() => setShowInlineSuggestions(true)}
                        onChange={(e) => {
                          setProductSearchQuery(e.target.value);
                          setSelectedProduct(null);
                          setShowInlineSuggestions(true);
                          if (itemError) setItemError(null);
                        }}
                        className="w-full h-11 pl-9 pr-8 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                      />
                      {productSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setProductSearchQuery('');
                            setSelectedProduct(null);
                            setShowInlineSuggestions(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                          title="Limpar seleção"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}

                      {/* Dropdown de produtos cadastrados */}
                      {showInlineSuggestions && !selectedProduct && (
                        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                          {inlineMatchingProducts.length === 0 ? (
                            <div className="p-3 text-xs text-slate-500 text-center">
                              {produtosCadastrados.length === 0
                                ? 'Nenhum produto cadastrado no sistema. Cadastre produtos na aba "Cadastro de Produtos".'
                                : 'Nenhum produto cadastrado encontrado para essa pesquisa.'}
                            </div>
                          ) : (
                            inlineMatchingProducts.map((prod) => (
                              <button
                                key={prod.id}
                                type="button"
                                onClick={() => {
                                  setSelectedProduct(prod);
                                  setProductSearchQuery(`${prod.codigo} - ${prod.descricao}`);
                                  setShowInlineSuggestions(false);
                                  setItemError(null);
                                }}
                                className="w-full px-3.5 py-2.5 text-left hover:bg-amber-50/70 transition-colors flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                                    {prod.codigo}
                                  </span>
                                  <span className="text-xs sm:text-sm text-slate-800 font-medium truncate">
                                    {prod.descricao}
                                  </span>
                                </div>
                                <span className="text-[11px] text-amber-700 font-semibold shrink-0">
                                  Selecionar
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleOpenProductSearchModal}
                      leftIcon={<Search className="w-4 h-4" />}
                      className="h-11 shrink-0"
                    >
                      <span className="hidden sm:inline">Lista de Produtos</span>
                    </Button>
                  </div>
                </div>

                {/* Quantidade */}
                <div className="lg:col-span-2">
                  <Input
                    label="Quantidade"
                    type="number"
                    min="1"
                    step="1"
                    value={itemQuantity}
                    onChange={(e) => {
                      setItemQuantity(e.target.value);
                      if (itemError) setItemError(null);
                    }}
                    required
                  />
                </div>

                {/* Botão + Adicionar Produto */}
                <div className="lg:col-span-3">
                  <Button
                    type="button"
                    variant="primary"
                    onClick={handleAddInlineProduct}
                    leftIcon={<Plus className="w-4 h-4" />}
                    className="w-full h-11"
                  >
                    Adicionar Produto
                  </Button>
                </div>
              </div>

              {/* Exibição do produto selecionado (Código e Descrição) */}
              {selectedProduct && (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs font-bold text-amber-800 bg-white border border-amber-300 px-2.5 py-1 rounded-md shrink-0">
                        {selectedProduct.codigo}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-amber-700 font-semibold">
                          Produto Selecionado
                        </p>
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {selectedProduct.descricao}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(null);
                        setProductSearchQuery('');
                      }}
                      className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition-colors"
                      title="Remover seleção"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {selectedProductDuplicateAlert && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2 shadow-sm">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs sm:text-sm font-bold text-amber-900">
                            Atenção: esta peça já possui saída em aberto para a placa{' '}
                            <span className="font-mono underline">{placaVeiculo.trim().toUpperCase()}</span>
                          </p>
                          <p className="text-xs text-amber-800">
                            Total já retirado: <strong>{selectedProductDuplicateAlert.totalSaido}</strong>
                            {selectedProductDuplicateAlert.totalDevolvido > 0 && (
                              <>
                                {' '}
                                · Devolvido: <strong>{selectedProductDuplicateAlert.totalDevolvido}</strong>
                              </>
                            )}{' '}
                            · Saldo em aberto:{' '}
                            <strong>{selectedProductDuplicateAlert.saldoEmAberto}</strong>
                          </p>
                          <div className="pt-1 space-y-1">
                            {selectedProductDuplicateAlert.saidasAnteriores.slice(0, 3).map((rec) => (
                              <div
                                key={rec.movId}
                                className="text-[11px] bg-white/80 border border-amber-200 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
                              >
                                <span className="font-mono font-semibold text-amber-900">
                                  {formatDateTimeBR(rec.dataHora)}
                                </span>
                                <span className="font-semibold text-slate-800">
                                  Qtd saída: {rec.quantidade}
                                </span>
                                <span className="text-slate-700">{rec.quemRetirou}</span>
                              </div>
                            ))}
                            {selectedProductDuplicateAlert.saidasAnteriores.length > 3 && (
                              <p className="text-[11px] text-amber-800 font-medium">
                                + {selectedProductDuplicateAlert.saidasAnteriores.length - 3} saída(s) anterior(es) para este veículo.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Lista/Tabela de produtos selecionados na movimentação */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                    Produtos Selecionados na Movimentação
                  </span>
                  <span className="text-xs text-slate-500 font-mono">
                    {itensMovimentacao.length} item(ns)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50/70 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Código</th>
                        <th className="py-3 px-4">Descrição do Produto</th>
                        <th className="py-3 px-4 w-36">Quantidade</th>
                        <th className="py-3 px-4 text-right w-28">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {itensMovimentacao.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                            Nenhum produto adicionado ainda. Pesquise e adicione produtos cadastrados acima.
                          </td>
                        </tr>
                      ) : (
                        itensMovimentacao.map((item) => {
                          const itemAlert = duplicateAlertByProductId.get(item.produtoId);
                          return (
                          <tr
                            key={item.produtoId}
                            className={itemAlert ? 'bg-amber-50/60 hover:bg-amber-50/80' : 'hover:bg-slate-50/60'}
                          >
                            <td className="py-3 px-4 font-mono font-bold text-slate-900">
                              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                                {item.codigo}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-800 font-medium">
                              <div className="flex flex-wrap items-center gap-2">
                                <span>{item.descricao}</span>
                                {itemAlert && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                                    <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span>
                                      Já saiu p/ {placaVeiculo.trim().toUpperCase()} (Em aberto: {itemAlert.saldoEmAberto})
                                    </span>
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={item.quantidade || ''}
                                onChange={(e) =>
                                  handleUpdateItemQuantity(item.produtoId, e.target.value)
                                }
                                className={`w-24 h-9 px-2.5 rounded-lg border text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 ${
                                  item.quantidade <= 0
                                    ? 'border-red-500 focus:ring-red-500/20'
                                    : 'border-slate-300 focus:border-amber-500 focus:ring-amber-500/20'
                                }`}
                              />
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.produtoId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remover</span>
                              </button>
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 1.3. Identificação do veículo e responsável */}
          <Card variant="glass">
            <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
              <CardTitle className="text-base text-slate-900 flex items-center gap-2">
                <Car className="w-4 h-4 text-amber-600" />
                <span>2. Identificação do Veículo e Responsável</span>
              </CardTitle>
            </CardHeader>

            <CardContent className="pt-5 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Input
                  label="Placa do Veículo"
                  placeholder="Ex: ABC-1D23"
                  value={placaVeiculo}
                  onChange={(e) => {
                    setPlacaVeiculo(e.target.value.toUpperCase());
                    if (formErrors.placaVeiculo) {
                      setFormErrors((prev) => ({
                        ...prev,
                        placaVeiculo: undefined,
                        general: undefined,
                      }));
                    }
                  }}
                  error={formErrors.placaVeiculo}
                  required
                />

                <Input
                  label="Modelo do Veículo"
                  placeholder="Ex: Sprinter 416 / VW Delivery"
                  value={modeloVeiculo}
                  onChange={(e) => {
                    setModeloVeiculo(e.target.value);
                    if (formErrors.modeloVeiculo) {
                      setFormErrors((prev) => ({
                        ...prev,
                        modeloVeiculo: undefined,
                        general: undefined,
                      }));
                    }
                  }}
                  error={formErrors.modeloVeiculo}
                  required
                />

                <Input
                  label="Vendedor (opcional)"
                  placeholder="Nome do vendedor"
                  value={responsavel}
                  onChange={(e) => setResponsavel(e.target.value)}
                />

                <Input
                  label="Mecânico (opcional)"
                  placeholder="Nome do mecânico"
                  value={mecanico}
                  onChange={(e) => setMecanico(e.target.value)}
                />
              </div>

              <div className="pt-4 border-t border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Quem realmente pegou a peça? <span className="font-normal text-slate-400">(opcional)</span>
                    </label>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Identifique se a retirada foi feita pelo vendedor ou pelo mecânico.
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setQuemPegou((prev) => (prev === 'vendedor' ? '' : 'vendedor'))
                      }
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-all ${
                        quemPegou === 'vendedor'
                          ? 'bg-amber-50 border-amber-500 text-amber-800 ring-2 ring-amber-500/20'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Vendedor</span>
                      {quemPegou === 'vendedor' && <Check className="w-3.5 h-3.5 text-amber-600" />}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setQuemPegou((prev) => (prev === 'mecanico' ? '' : 'mecanico'))
                      }
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-all ${
                        quemPegou === 'mecanico'
                          ? 'bg-amber-50 border-amber-500 text-amber-800 ring-2 ring-amber-500/20'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Mecânico</span>
                      {quemPegou === 'mecanico' && <Check className="w-3.5 h-3.5 text-amber-600" />}
                    </button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Alerta preventivo consolidado de saída duplicada (quando placa e peças já têm saída em aberto) */}
          {itemsDuplicateAlerts.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-3 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0 mt-0.5">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h4 className="text-sm font-bold text-amber-950">
                    Alerta de possível saída duplicada para a placa{' '}
                    <span className="font-mono underline">{placaVeiculo.trim().toUpperCase()}</span>
                  </h4>
                  <p className="text-xs text-amber-900">
                    {itemsDuplicateAlerts.length === 1
                      ? 'A peça abaixo já possui saída anterior em aberto (saídas maiores que devoluções) para este veículo:'
                      : 'As peças abaixo já possuem saídas anteriores em aberto (saídas maiores que devoluções) para este veículo:'}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {itemsDuplicateAlerts.map((alert) => (
                  <div
                    key={alert.produtoId}
                    className="rounded-xl bg-white/90 border border-amber-300 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                          {alert.codigo}
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {alert.descricao}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                          Já saiu: {alert.totalSaido}
                        </span>
                        {alert.totalDevolvido > 0 && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Devolvido: {alert.totalDevolvido}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 border border-amber-300">
                          Em aberto: {alert.saldoEmAberto}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Últimas saídas registradas para esta placa:
                      </p>
                      {alert.saidasAnteriores.slice(0, 5).map((rec) => (
                        <div
                          key={rec.movId}
                          className="text-xs bg-amber-50/50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
                        >
                          <span className="font-mono font-semibold text-slate-800">
                            {formatDateTimeBR(rec.dataHora)}
                          </span>
                          <span className="font-semibold text-amber-900">
                            Qtd saída: {rec.quantidade}
                          </span>
                          <span className="text-slate-700">{rec.quemRetirou}</span>
                        </div>
                      ))}
                      {alert.saidasAnteriores.length > 5 && (
                        <p className="text-[11px] text-amber-800 font-medium">
                          + {alert.saidasAnteriores.length - 5} outro(s) registro(s) de saída anterior(es).
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 1.4. Botões de ação na parte inferior */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={handleCancelForm} disabled={isSaving}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {editingMov ? 'Salvar' : 'Salvar Movimentação'}
            </Button>
          </div>
        </form>

        {/* Janela (Modal) de Pesquisa de Produtos */}
        <Modal
          isOpen={isProductModalOpen}
          onClose={() => setIsProductModalOpen(false)}
          title="Pesquisar Produtos Cadastrados"
          description="Pesquise pelo código ou descrição, selecione o produto e informe a quantidade."
          maxWidth="xl"
        >
          <div className="space-y-4">
            {modalError && (
              <Alert type="error" onClose={() => setModalError(null)}>
                {modalError}
              </Alert>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar por código ou descrição do produto..."
                value={modalProductSearch}
                onChange={(e) => setModalProductSearch(e.target.value)}
                autoFocus
                className="w-full h-10 pl-9 pr-4 rounded-lg bg-slate-50 border border-slate-300 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
              />
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4">Código</th>
                    <th className="py-2.5 px-4">Descrição do Produto</th>
                    <th className="py-2.5 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modalMatchingProducts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-slate-500 text-xs">
                        {produtosCadastrados.length === 0
                          ? 'Nenhum produto cadastrado. Cadastre primeiro em Gestão de Estoque > Cadastro de Produtos.'
                          : 'Nenhum produto encontrado para essa pesquisa.'}
                      </td>
                    </tr>
                  ) : (
                    modalMatchingProducts.map((prod) => {
                      const isSelected = modalSelectedProduct?.id === prod.id;
                      return (
                        <tr
                          key={prod.id}
                          onClick={() => {
                            setModalSelectedProduct(prod);
                            setModalError(null);
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                            {prod.codigo}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800">{prod.descricao}</td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleModalSelectOnly(prod);
                                }}
                                className="px-2.5 py-1 rounded-md text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors"
                              >
                                Selecionar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {modalSelectedProduct && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-mono text-xs font-bold text-amber-800">
                      {modalSelectedProduct.codigo}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate mt-0.5">
                    {modalSelectedProduct.descricao}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="text-xs font-semibold text-slate-700">Qtd:</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={modalQuantity}
                    onChange={(e) => {
                      setModalQuantity(e.target.value);
                      if (modalError) setModalError(null);
                    }}
                    className="w-20 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:border-amber-500"
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleModalAddDirectly}
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                  >
                    Adicionar
                  </Button>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsProductModalOpen(false)}
              >
                Fechar
              </Button>
            </div>
          </div>
        </Modal>

        {/* Modal de Confirmação de Saída Duplicada */}
        <Modal
          isOpen={isDuplicateConfirmOpen}
          onClose={() => {
            if (!isSaving) setIsDuplicateConfirmOpen(false);
          }}
          title="Confirmar Saída Repetida para o Veículo"
          maxWidth="xl"
        >
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-semibold text-amber-950 leading-relaxed">
                {itemsDuplicateAlerts.length === 1
                  ? `Esta peça já teve saída para a placa ${placaVeiculo.trim().toUpperCase()}. Deseja registrar mesmo assim?`
                  : `As peças abaixo já tiveram saída para a placa ${placaVeiculo.trim().toUpperCase()}. Deseja registrar mesmo assim?`}
              </p>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
              {itemsDuplicateAlerts.map((alert) => (
                <div
                  key={alert.produtoId}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                        {alert.codigo}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {alert.descricao}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                        Saídas: {alert.totalSaido}
                      </span>
                      {alert.totalDevolvido > 0 && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Devolvido: {alert.totalDevolvido}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 border border-amber-300">
                        Em aberto: {alert.saldoEmAberto}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    {alert.saidasAnteriores.slice(0, 5).map((rec) => (
                      <div
                        key={rec.movId}
                        className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
                      >
                        <span className="font-mono font-semibold text-slate-800">
                          {formatDateTimeBR(rec.dataHora)}
                        </span>
                        <span className="font-semibold text-amber-900">
                          Qtd saída: {rec.quantidade}
                        </span>
                        <span className="text-slate-700">{rec.quemRetirou}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsDuplicateConfirmOpen(false)}
                disabled={isSaving}
              >
                Cancelar/Revisar
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={isSaving}
                onClick={() => {
                  setIsDuplicateConfirmOpen(false);
                  void executeSaveMovimentacao();
                }}
              >
                Confirmar Saída
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // TELA PRINCIPAL: BOTÃO + NOVA MOVIMENTAÇÃO, FILTROS E TABELA
  // =========================================================================
  return (
    <div className="space-y-6 text-left">
      {/* Header com botão "+ Nova Movimentação" */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <span>Movimentações</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Gestão de Estoque · Registro e acompanhamento de retiradas de produtos.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={handleOpenCreate}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Nova Movimentação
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

      {/* 2 & 3. Campo de pesquisa e Filtros (Responsável, Placa do Veículo e Período) */}
      <Card variant="glass">
        <CardContent className="p-4 space-y-3">
          {/* Pesquisa geral */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Pesquisar movimentações por produto, código, modelo, placa ou responsável..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-10 pl-9 pr-4 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all"
            />
          </div>

          {/* Filtros independentes ou combinados */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Responsável
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Nome do responsável"
                  value={filterResponsavel}
                  onChange={(e) => setFilterResponsavel(e.target.value)}
                  className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Placa do Veículo
              </label>
              <div className="relative">
                <Car className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Ex: ABC-1D23"
                  value={filterPlaca}
                  onChange={(e) => setFilterPlaca(e.target.value.toUpperCase())}
                  className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div>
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

            <div>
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

            <div className="flex items-center">
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearAllFilters}
                  leftIcon={<FilterX className="w-3.5 h-3.5" />}
                  className="w-full h-9 text-xs text-slate-600 hover:text-slate-900 border border-slate-200"
                >
                  Limpar filtros
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabela de Movimentações */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CardTitle className="text-base sm:text-lg text-slate-900">
                Histórico de Movimentações
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                {filteredMovimentacoes.length} registro(s)
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleOpenReturnModal()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Peça Devolvida</span>
            </button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 sm:px-5">Data e Hora</th>
                  <th className="py-3.5 px-4 sm:px-5">Produtos Movimentados</th>
                  <th className="py-3.5 px-4 sm:px-5">Placa do Veículo</th>
                  <th className="py-3.5 px-4 sm:px-5">Modelo do Veículo</th>
                  <th className="py-3.5 px-4 sm:px-5">Responsável</th>
                  <th className="py-3.5 px-4 sm:px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Carregando movimentações...
                    </td>
                  </tr>
                ) : filteredMovimentacoes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      {hasActiveFilters
                        ? 'Nenhuma movimentação encontrada para os filtros aplicados.'
                        : 'Nenhuma movimentação registrada. Clique em "+ Nova Movimentação".'}
                    </td>
                  </tr>
                ) : (
                  filteredMovimentacoes.map((mov) => {
                    const isDevolucao = mov.tipo === 'devolucao';
                    return (
                      <tr
                        key={mov.id}
                        className={`transition-colors align-top ${
                          isDevolucao
                            ? 'bg-emerald-50/35 hover:bg-emerald-50/60'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {/* Data e Hora + Tipo */}
                        <td className="py-3.5 px-4 sm:px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                          <div className="space-y-1.5">
                            <div>{formatDateTimeBR(mov.dataHora)}</div>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-sans font-bold uppercase tracking-wide border ${
                                isDevolucao
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {isDevolucao ? (
                                <>
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  <span>Peça Devolvida</span>
                                </>
                              ) : (
                                <span>Saída</span>
                              )}
                            </span>
                          </div>
                        </td>

                        {/* Produtos Movimentados */}
                        <td className="py-3.5 px-4 sm:px-5">
                          <div className="space-y-1.5">
                            {mov.itens.map((item, idx) => (
                              <div
                                key={`${mov.id}-${item.produtoId}-${idx}`}
                                className={`flex items-center gap-2 text-xs rounded-lg px-2.5 py-1.5 border ${
                                  isDevolucao
                                    ? 'bg-white border-emerald-200/80'
                                    : 'bg-slate-50 border-slate-200/80'
                                }`}
                              >
                                <span
                                  className={`font-mono font-bold px-1.5 py-0.5 rounded shrink-0 border ${
                                    isDevolucao
                                      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                      : 'text-amber-800 bg-amber-50 border-amber-200'
                                  }`}
                                >
                                  {item.codigo}
                                </span>
                                <span className="text-slate-800 font-medium flex-1 min-w-0 break-words">
                                  {item.descricao}
                                </span>
                                <span
                                  className={`font-mono font-bold bg-white border px-2 py-0.5 rounded shrink-0 ${
                                    isDevolucao
                                      ? 'text-emerald-800 border-emerald-200'
                                      : 'text-slate-900 border-slate-200'
                                  }`}
                                >
                                  {isDevolucao ? `Dev.: ${item.quantidade}` : `Qtd: ${item.quantidade}`}
                                </span>
                              </div>
                            ))}
                            {mov.observacao && (
                              <p className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded-md px-2 py-1">
                                <span className="font-semibold">Obs.:</span> {mov.observacao}
                              </p>
                            )}
                          </div>
                        </td>

                        {/* Placa do Veículo */}
                        <td className="py-3.5 px-4 sm:px-5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-xs">
                            <Hash className="w-3 h-3 text-slate-500" />
                            <span>{mov.placaVeiculo}</span>
                          </span>
                        </td>

                        {/* Modelo do Veículo */}
                        <td className="py-3.5 px-4 sm:px-5 text-slate-800 font-medium">
                          {mov.modeloVeiculo}
                        </td>

                        {/* Responsável */}
                        <td className="py-3.5 px-4 sm:px-5 text-slate-700 font-medium">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{mov.responsavel || 'Não informado'}</span>
                            </div>
                            {mov.mecanico && (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                <Wrench className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{mov.mecanico}</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Ações: Peça Devolvida / Editar / Excluir */}
                        <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {!isDevolucao && (
                              <button
                                type="button"
                                onClick={() => handleOpenReturnModal(mov)}
                                className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 border border-transparent hover:border-emerald-200 transition-colors flex items-center gap-1 text-xs"
                                title="Registrar peça devolvida desta saída"
                                aria-label="Registrar peça devolvida"
                              >
                                <RotateCcw className="w-4 h-4" />
                                <span className="hidden lg:inline font-medium">Peça Devolvida</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleOpenEdit(mov)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                              title="Editar movimentação"
                              aria-label="Editar movimentação"
                            >
                              <Edit2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Editar</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingMov(mov)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                              title="Excluir movimentação"
                              aria-label="Excluir movimentação"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Excluir</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Modal de Registro de Peça Devolvida */}
      <Modal
        isOpen={isReturnModalOpen}
        onClose={() => {
          if (!isSavingReturn) setIsReturnModalOpen(false);
        }}
        title="Registrar Peça Devolvida"
        description="Informe a(s) peça(s) devolvida(s) e os dados do veículo para registrar no histórico e nos relatórios."
        maxWidth="xl"
      >
        <form onSubmit={handleSaveReturn} className="space-y-3" noValidate>
          {returnError && (
            <Alert type="error" onClose={() => setReturnError(null)}>
              {returnError}
            </Alert>
          )}

          {saidasDisponiveis.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Vincular a uma saída registrada <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <select
                value={returnOriginMovId}
                onChange={(e) => handleSelectReturnOrigin(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-emerald-500 focus:bg-white"
              >
                <option value="">Selecionar saída para preencher automaticamente...</option>
                {saidasDisponiveis.map((s) => {
                  const firstItem = s.itens[0];
                  const resumoItem = firstItem
                    ? `${firstItem.codigo} - ${firstItem.descricao}${s.itens.length > 1 ? ` (+${s.itens.length - 1})` : ''}`
                    : 'Sem itens';
                  return (
                    <option key={s.id} value={s.id}>
                      {formatDateTimeBR(s.dataHora)} · {s.placaVeiculo} ({s.modeloVeiculo}) · {resumoItem}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Adicionar produto cadastrado */}
          <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-7 relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Adicionar Peça Devolvida
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Pesquisar produto por código ou descrição..."
                    value={returnProductQuery}
                    onFocus={() => setReturnShowSuggestions(true)}
                    onChange={(e) => {
                      setReturnProductQuery(e.target.value);
                      setReturnSelectedProduct(null);
                      setReturnShowSuggestions(true);
                      if (returnError) setReturnError(null);
                    }}
                    className="w-full h-9 pl-9 pr-3 rounded-lg bg-white border border-slate-300 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                  {returnShowSuggestions && !returnSelectedProduct && (
                    <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-40 overflow-y-auto divide-y divide-slate-100">
                      {returnMatchingProducts.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">
                          Nenhum produto cadastrado encontrado.
                        </div>
                      ) : (
                        returnMatchingProducts.map((prod) => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => {
                              setReturnSelectedProduct(prod);
                              setReturnProductQuery(`${prod.codigo} - ${prod.descricao}`);
                              setReturnShowSuggestions(false);
                              setReturnError(null);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-emerald-50/70 transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                                {prod.codigo}
                              </span>
                              <span className="text-xs text-slate-800 font-medium truncate">
                                {prod.descricao}
                              </span>
                            </div>
                            <span className="text-[11px] text-emerald-700 font-semibold shrink-0">
                              Selecionar
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Qtd
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={returnItemQuantity}
                  onChange={(e) => setReturnItemQuantity(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="sm:col-span-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddReturnProduct}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  className="w-full h-9 text-xs text-emerald-700 border-emerald-300 bg-white hover:bg-emerald-50 hover:text-emerald-800"
                >
                  Adicionar Peça
                </Button>
              </div>
            </div>

            {/* Lista de peças que estão sendo devolvidas */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="bg-emerald-50/60 px-3 py-1.5 border-b border-slate-200 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-emerald-900 uppercase tracking-wider">
                  Peças Devolvidas nesta Movimentação
                </span>
                <span className="text-[11px] font-mono text-emerald-700">
                  {returnItens.length} item(ns)
                </span>
              </div>
              {returnItens.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-500">
                  Selecione uma saída acima ou adicione os produtos devolvidos.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-32 overflow-y-auto">
                  {returnItens.map((item) => (
                    <div
                      key={item.produtoId}
                      className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                          {item.codigo}
                        </span>
                        <span className="text-slate-800 font-medium truncate">
                          {item.descricao}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="text-[11px] text-slate-500">Qtd:</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={item.quantidade || ''}
                          onChange={(e) =>
                            handleUpdateReturnItemQuantity(item.produtoId, e.target.value)
                          }
                          className="w-16 h-7 px-2 rounded-md border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveReturnItem(item.produtoId)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                          title="Remover peça desta devolução"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Dados do Veículo e Responsáveis */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Input
              label="Placa do Veículo"
              placeholder="Ex: ABC-1D23"
              value={returnPlaca}
              onChange={(e) => setReturnPlaca(e.target.value.toUpperCase())}
              required
            />
            <Input
              label="Modelo do Veículo"
              placeholder="Ex: Sprinter 416 / VW Delivery"
              value={returnModelo}
              onChange={(e) => setReturnModelo(e.target.value)}
              required
            />
            <Input
              label="Vendedor (opcional)"
              placeholder="Nome do vendedor"
              value={returnResponsavel}
              onChange={(e) => setReturnResponsavel(e.target.value)}
            />
            <Input
              label="Mecânico (opcional)"
              placeholder="Nome do mecânico"
              value={returnMecanico}
              onChange={(e) => setReturnMecanico(e.target.value)}
            />
          </div>

          <Input
            label="Observação da Devolução (opcional)"
            placeholder="Ex: Peça não aplicada / sobrou na manutenção"
            value={returnObservacao}
            onChange={(e) => setReturnObservacao(e.target.value)}
          />

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsReturnModalOpen(false)}
              disabled={isSavingReturn}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSavingReturn}
              leftIcon={<RotateCcw className="w-4 h-4" />}
            >
              Confirmar Devolução
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal de Confirmação de Exclusão */}
      <Modal
        isOpen={Boolean(deletingMov)}
        onClose={() => setDeletingMov(null)}
        title="Excluir Movimentação"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Tem certeza de que deseja excluir esta movimentação? Essa ação não poderá ser desfeita.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeletingMov(null)}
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
              Confirmar exclusão
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
