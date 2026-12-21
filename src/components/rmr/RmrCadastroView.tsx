import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ClipboardList,
  CreditCard,
  Building2,
  Users,
  Plus,
  Edit2,
  Trash2,
  Wrench,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/Alert';
import type {
  RmrTipoCartao,
  RmrOrgao,
  RmrTipoServico,
  RmrCliente,
  RmrStoreData,
} from '../../types/rmr';
import { getSupabaseClient } from '../../lib/supabase';
import {
  EMPTY_RMR_DATA,
  fetchLatestRmrData as loadLatestRmrData,
  persistRmrData as saveLatestRmrData,
} from '../../utils/rmrStorage';

type RmrSection = 'clientes' | 'cartoes' | 'orgaos' | 'servicos';

export const RmrCadastroView: React.FC = () => {
  const [activeSection, setActiveSection] = useState<RmrSection>('clientes');
  const [rmrData, setRmrData] = useState<RmrStoreData>(EMPTY_RMR_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modal Tipo de Cartão
  const [isCartaoModalOpen, setIsCartaoModalOpen] = useState(false);
  const [editingCartao, setEditingCartao] = useState<RmrTipoCartao | null>(null);
  const [cartaoNome, setCartaoNome] = useState('');
  const [cartaoError, setCartaoError] = useState<string | null>(null);

  // Modal Órgão
  const [isOrgaoModalOpen, setIsOrgaoModalOpen] = useState(false);
  const [editingOrgao, setEditingOrgao] = useState<RmrOrgao | null>(null);
  const [orgaoNome, setOrgaoNome] = useState('');
  const [orgaoError, setOrgaoError] = useState<string | null>(null);

  // Modal Tipo de Serviço
  const [isServicoModalOpen, setIsServicoModalOpen] = useState(false);
  const [editingServico, setEditingServico] = useState<RmrTipoServico | null>(null);
  const [servicoNome, setServicoNome] = useState('');
  const [servicoError, setServicoError] = useState<string | null>(null);

  // Modal Cliente
  const [isClienteModalOpen, setIsClienteModalOpen] = useState(false);
  const [editingCliente, setEditingCliente] = useState<RmrCliente | null>(null);
  const [clienteNome, setClienteNome] = useState('');
  const [clienteCartaoId, setClienteCartaoId] = useState('');
  const [clienteOrgaoId, setClienteOrgaoId] = useState('');
  const [clienteErrors, setClienteErrors] = useState<{
    nome?: string;
    tipoCartaoId?: string;
    orgaoId?: string;
    general?: string;
  }>({});

  // Modal Exclusão
  const [deletingTarget, setDeletingTarget] = useState<
    | { kind: 'cartao'; item: RmrTipoCartao }
    | { kind: 'orgao'; item: RmrOrgao }
    | { kind: 'servico'; item: RmrTipoServico }
    | { kind: 'cliente'; item: RmrCliente }
    | null
  >(null);

  const showFeedback = (msg: string) => {
    setFeedbackMessage(msg);
    setTimeout(() => setFeedbackMessage(null), 4000);
  };

  const fetchLatestRmrData = useCallback(() => loadLatestRmrData(), []);

  const persistRmrData = useCallback((nextData: RmrStoreData) => saveLatestRmrData(nextData), []);

  const loadRmrData = useCallback(async () => {
    try {
      const latest = await fetchLatestRmrData();
      setRmrData((prev) =>
        JSON.stringify(prev) !== JSON.stringify(latest) ? latest : prev
      );
    } catch (err) {
      console.error('Erro ao carregar cadastros RMR:', err);
    } finally {
      setIsLoading(false);
    }
  }, [fetchLatestRmrData]);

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
        .channel('rmr-cadastro-realtime-sync')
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

  const cartoesMap = useMemo(
    () => new Map(rmrData.cartoes.map((c) => [c.id, c.nome])),
    [rmrData.cartoes]
  );
  const orgaosMap = useMemo(
    () => new Map(rmrData.orgaos.map((o) => [o.id, o.nome])),
    [rmrData.orgaos]
  );

  // =========================================================================
  // TIPOS DE CARTÕES
  // =========================================================================
  const openCreateCartao = () => {
    setEditingCartao(null);
    setCartaoNome('');
    setCartaoError(null);
    setIsCartaoModalOpen(true);
  };

  const openEditCartao = (cartao: RmrTipoCartao) => {
    setEditingCartao(cartao);
    setCartaoNome(cartao.nome);
    setCartaoError(null);
    setIsCartaoModalOpen(true);
  };

  const handleSaveCartao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanNome = cartaoNome.trim();
    if (!cleanNome) {
      setCartaoError('Informe o nome do tipo de cartão.');
      return;
    }

    setIsSaving(true);
    setCartaoError(null);
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const duplicate = current.cartoes.some(
        (c) =>
          c.nome.toLowerCase() === cleanNome.toLowerCase() &&
          (!editingCartao || c.id !== editingCartao.id)
      );
      if (duplicate) {
        setCartaoError('Já existe um tipo de cartão cadastrado com este nome.');
        return;
      }

      const now = new Date().toISOString();
      const nextCartoes = editingCartao
        ? current.cartoes.map((c) =>
            c.id === editingCartao.id ? { ...c, nome: cleanNome, updatedAt: now } : c
          )
        : [
            {
              id: `cartao-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              nome: cleanNome,
              createdAt: now,
              updatedAt: now,
            },
            ...current.cartoes,
          ];

      const nextClientes = editingCartao
        ? current.clientes.map((cli) =>
            cli.tipoCartaoId === editingCartao.id
              ? { ...cli, tipoCartaoNome: cleanNome, updatedAt: now }
              : cli
          )
        : current.clientes;

      const nextData: RmrStoreData = {
        ...current,
        cartoes: nextCartoes,
        clientes: nextClientes,
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setIsCartaoModalOpen(false);
      setEditingCartao(null);
      setCartaoNome('');
      showFeedback(
        editingCartao
          ? `Tipo de cartão "${cleanNome}" atualizado com sucesso!`
          : `Tipo de cartão "${cleanNome}" cadastrado com sucesso!`
      );
    } catch (err: any) {
      setCartaoError(`Erro ao salvar tipo de cartão: ${err?.message || 'Tente novamente.'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // ÓRGÃOS
  // =========================================================================
  const openCreateOrgao = () => {
    setEditingOrgao(null);
    setOrgaoNome('');
    setOrgaoError(null);
    setIsOrgaoModalOpen(true);
  };

  const openEditOrgao = (orgao: RmrOrgao) => {
    setEditingOrgao(orgao);
    setOrgaoNome(orgao.nome);
    setOrgaoError(null);
    setIsOrgaoModalOpen(true);
  };

  const handleSaveOrgao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanNome = orgaoNome.trim();
    if (!cleanNome) {
      setOrgaoError('Informe o nome do órgão.');
      return;
    }

    setIsSaving(true);
    setOrgaoError(null);
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const duplicate = current.orgaos.some(
        (o) =>
          o.nome.toLowerCase() === cleanNome.toLowerCase() &&
          (!editingOrgao || o.id !== editingOrgao.id)
      );
      if (duplicate) {
        setOrgaoError('Já existe um órgão cadastrado com este nome.');
        return;
      }

      const now = new Date().toISOString();
      const nextOrgaos = editingOrgao
        ? current.orgaos.map((o) =>
            o.id === editingOrgao.id ? { ...o, nome: cleanNome, updatedAt: now } : o
          )
        : [
            {
              id: `orgao-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              nome: cleanNome,
              createdAt: now,
              updatedAt: now,
            },
            ...current.orgaos,
          ];

      const nextClientes = editingOrgao
        ? current.clientes.map((cli) =>
            cli.orgaoId === editingOrgao.id
              ? { ...cli, orgaoNome: cleanNome, updatedAt: now }
              : cli
          )
        : current.clientes;

      const nextData: RmrStoreData = {
        ...current,
        orgaos: nextOrgaos,
        clientes: nextClientes,
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setIsOrgaoModalOpen(false);
      setEditingOrgao(null);
      setOrgaoNome('');
      showFeedback(
        editingOrgao
          ? `Órgão "${cleanNome}" atualizado com sucesso!`
          : `Órgão "${cleanNome}" cadastrado com sucesso!`
      );
    } catch (err: any) {
      setOrgaoError(`Erro ao salvar órgão: ${err?.message || 'Tente novamente.'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // TIPOS DE SERVIÇOS
  // =========================================================================
  const openCreateServico = () => {
    setEditingServico(null);
    setServicoNome('');
    setServicoError(null);
    setIsServicoModalOpen(true);
  };

  const openEditServico = (servico: RmrTipoServico) => {
    setEditingServico(servico);
    setServicoNome(servico.nome);
    setServicoError(null);
    setIsServicoModalOpen(true);
  };

  const handleSaveServico = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanNome = servicoNome.trim();
    if (!cleanNome) {
      setServicoError('Informe o nome do tipo de serviço.');
      return;
    }

    setIsSaving(true);
    setServicoError(null);
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const duplicate = current.tiposServicos.some(
        (s) =>
          s.nome.toLowerCase() === cleanNome.toLowerCase() &&
          (!editingServico || s.id !== editingServico.id)
      );
      if (duplicate) {
        setServicoError('Já existe um tipo de serviço cadastrado com este nome.');
        return;
      }

      const now = new Date().toISOString();
      const nextServicos = editingServico
        ? current.tiposServicos.map((s) =>
            s.id === editingServico.id ? { ...s, nome: cleanNome, updatedAt: now } : s
          )
        : [
            {
              id: `serv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              nome: cleanNome,
              createdAt: now,
              updatedAt: now,
            },
            ...current.tiposServicos,
          ];

      const nextData: RmrStoreData = {
        ...current,
        tiposServicos: nextServicos,
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setIsServicoModalOpen(false);
      setEditingServico(null);
      setServicoNome('');
      showFeedback(
        editingServico
          ? `Tipo de serviço "${cleanNome}" atualizado com sucesso!`
          : `Tipo de serviço "${cleanNome}" cadastrado com sucesso!`
      );
    } catch (err: any) {
      setServicoError(`Erro ao salvar tipo de serviço: ${err?.message || 'Tente novamente.'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // CLIENTES
  // =========================================================================
  const openCreateCliente = () => {
    setEditingCliente(null);
    setClienteNome('');
    setClienteCartaoId('');
    setClienteOrgaoId('');
    setClienteErrors({});
    setIsClienteModalOpen(true);
  };

  const openEditCliente = (cliente: RmrCliente) => {
    setEditingCliente(cliente);
    setClienteNome(cliente.nome);
    setClienteCartaoId(cliente.tipoCartaoId);
    setClienteOrgaoId(cliente.orgaoId);
    setClienteErrors({});
    setIsClienteModalOpen(true);
  };

  const handleSaveCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanNome = clienteNome.trim();
    const errors: typeof clienteErrors = {};

    if (!cleanNome) {
      errors.nome = 'Informe o nome do cliente.';
    }
    if (!clienteCartaoId) {
      errors.tipoCartaoId = 'Selecione o tipo de cartão.';
    }
    if (!clienteOrgaoId) {
      errors.orgaoId = 'Selecione o órgão.';
    }

    if (Object.keys(errors).length > 0) {
      setClienteErrors({
        ...errors,
        general: 'Preencha todos os campos obrigatórios antes de salvar.',
      });
      return;
    }

    setIsSaving(true);
    setClienteErrors({});
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      const selectedCartao = current.cartoes.find((c) => c.id === clienteCartaoId);
      const selectedOrgao = current.orgaos.find((o) => o.id === clienteOrgaoId);

      if (!selectedCartao) {
        setClienteErrors({
          tipoCartaoId: 'Tipo de cartão não encontrado. Selecione novamente.',
        });
        return;
      }
      if (!selectedOrgao) {
        setClienteErrors({
          orgaoId: 'Órgão não encontrado. Selecione novamente.',
        });
        return;
      }

      const now = new Date().toISOString();
      const nextClientes = editingCliente
        ? current.clientes.map((cli) =>
            cli.id === editingCliente.id
              ? {
                  ...cli,
                  nome: cleanNome,
                  tipoCartaoId: selectedCartao.id,
                  tipoCartaoNome: selectedCartao.nome,
                  orgaoId: selectedOrgao.id,
                  orgaoNome: selectedOrgao.nome,
                  updatedAt: now,
                }
              : cli
          )
        : [
            {
              id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              nome: cleanNome,
              tipoCartaoId: selectedCartao.id,
              tipoCartaoNome: selectedCartao.nome,
              orgaoId: selectedOrgao.id,
              orgaoNome: selectedOrgao.nome,
              createdAt: now,
              updatedAt: now,
            },
            ...current.clientes,
          ];

      const nextData: RmrStoreData = {
        ...current,
        clientes: nextClientes,
      };

      await persistRmrData(nextData);
      setRmrData(nextData);
      setIsClienteModalOpen(false);
      setEditingCliente(null);
      setClienteNome('');
      setClienteCartaoId('');
      setClienteOrgaoId('');
      showFeedback(
        editingCliente
          ? `Cliente "${cleanNome}" atualizado com sucesso!`
          : `Cliente "${cleanNome}" cadastrado com sucesso!`
      );
    } catch (err: any) {
      setClienteErrors({
        general: `Erro ao salvar cliente: ${err?.message || 'Tente novamente.'}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // EXCLUSÃO
  // =========================================================================
  const handleConfirmDelete = async () => {
    if (!deletingTarget || isDeleting) return;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const current = await fetchLatestRmrData();
      let nextData: RmrStoreData = current;
      let successMsg = '';

      if (deletingTarget.kind === 'cartao') {
        const linkedCount = current.clientes.filter(
          (c) => c.tipoCartaoId === deletingTarget.item.id
        ).length;
        if (linkedCount > 0) {
          setErrorMessage(
            `Não é possível excluir o tipo de cartão "${deletingTarget.item.nome}" porque ele está vinculado a ${linkedCount} cliente(s).`
          );
          setDeletingTarget(null);
          return;
        }
        nextData = {
          ...current,
          cartoes: current.cartoes.filter((c) => c.id !== deletingTarget.item.id),
        };
        successMsg = 'Tipo de cartão excluído com sucesso.';
      } else if (deletingTarget.kind === 'orgao') {
        const linkedCount = current.clientes.filter(
          (c) => c.orgaoId === deletingTarget.item.id
        ).length;
        if (linkedCount > 0) {
          setErrorMessage(
            `Não é possível excluir o órgão "${deletingTarget.item.nome}" porque ele está vinculado a ${linkedCount} cliente(s).`
          );
          setDeletingTarget(null);
          return;
        }
        nextData = {
          ...current,
          orgaos: current.orgaos.filter((o) => o.id !== deletingTarget.item.id),
        };
        successMsg = 'Órgão excluído com sucesso.';
      } else if (deletingTarget.kind === 'servico') {
        nextData = {
          ...current,
          tiposServicos: current.tiposServicos.filter((s) => s.id !== deletingTarget.item.id),
        };
        successMsg = 'Tipo de serviço excluído com sucesso.';
      } else {
        nextData = {
          ...current,
          clientes: current.clientes.filter((c) => c.id !== deletingTarget.item.id),
        };
        successMsg = 'Cliente excluído com sucesso.';
      }

      await persistRmrData(nextData);
      setRmrData(nextData);
      setDeletingTarget(null);
      showFeedback(successMsg);
    } catch (err: any) {
      setErrorMessage(`Erro ao excluir registro: ${err?.message || 'Tente novamente.'}`);
      setDeletingTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const renderPrimaryAction = () => {
    if (activeSection === 'cartoes') {
      return (
        <Button
          variant="primary"
          onClick={openCreateCartao}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Novo Tipo de Cartão
        </Button>
      );
    }
    if (activeSection === 'orgaos') {
      return (
        <Button
          variant="primary"
          onClick={openCreateOrgao}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Novo Órgão
        </Button>
      );
    }
    if (activeSection === 'servicos') {
      return (
        <Button
          variant="primary"
          onClick={openCreateServico}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Novo Tipo de Serviço
        </Button>
      );
    }
    return (
      <Button
        variant="primary"
        onClick={openCreateCliente}
        leftIcon={<Plus className="w-4 h-4" />}
      >
        Novo Cliente
      </Button>
    );
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <ClipboardList className="w-5 h-5" />
            </div>
            <span>Cadastro</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            RMR · Gerencie tipos de cartões, órgãos, tipos de serviços e clientes.
          </p>
        </div>

        {renderPrimaryAction()}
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

      {/* Navegação interna: Clientes | Tipos de Cartões | Órgãos */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveSection('clientes')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all border ${
            activeSection === 'clientes'
              ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Clientes</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono ${
              activeSection === 'clientes'
                ? 'bg-amber-200/70 text-amber-900'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {rmrData.clientes.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('cartoes')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all border ${
            activeSection === 'cartoes'
              ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          <span>Tipos de Cartões</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono ${
              activeSection === 'cartoes'
                ? 'bg-amber-200/70 text-amber-900'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {rmrData.cartoes.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('orgaos')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all border ${
            activeSection === 'orgaos'
              ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Órgãos</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono ${
              activeSection === 'orgaos'
                ? 'bg-amber-200/70 text-amber-900'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {rmrData.orgaos.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('servicos')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all border ${
            activeSection === 'servicos'
              ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Wrench className="w-4 h-4" />
          <span>Tipos de Serviços</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono ${
              activeSection === 'servicos'
                ? 'bg-amber-200/70 text-amber-900'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {rmrData.tiposServicos.length}
          </span>
        </button>
      </div>

      {/* Seção Clientes */}
      {activeSection === 'clientes' && (
        <Card variant="glass" className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base sm:text-lg text-slate-900">
                Clientes Cadastrados
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                {rmrData.clientes.length} registro(s)
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 sm:px-6">Nome do Cliente</th>
                    <th className="py-3.5 px-4 sm:px-6">Tipo de Cartão</th>
                    <th className="py-3.5 px-4 sm:px-6">Órgão</th>
                    <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading && rmrData.clientes.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        Carregando clientes do banco de dados...
                      </td>
                    </tr>
                  ) : rmrData.clientes.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        Nenhum cliente cadastrado. Clique em &quot;+ Novo Cliente&quot;.
                      </td>
                    </tr>
                  ) : (
                    rmrData.clientes.map((cliente) => (
                      <tr key={cliente.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 sm:px-6 font-semibold text-slate-900">
                          {cliente.nome}
                        </td>
                        <td className="py-3.5 px-4 sm:px-6">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                            <CreditCard className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {cartoesMap.get(cliente.tipoCartaoId) || cliente.tipoCartaoNome || '-'}
                            </span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 sm:px-6 text-slate-700 font-medium">
                          <div className="inline-flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>
                              {orgaosMap.get(cliente.orgaoId) || cliente.orgaoNome || '-'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 sm:px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCliente(cliente)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                              title="Editar cliente"
                              aria-label="Editar cliente"
                            >
                              <Edit2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTarget({ kind: 'cliente', item: cliente })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                              title="Excluir cliente"
                              aria-label="Excluir cliente"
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
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Seção Tipos de Cartões */}
      {activeSection === 'cartoes' && (
        <Card variant="glass" className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base sm:text-lg text-slate-900">
                Tipos de Cartões Cadastrados
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                {rmrData.cartoes.length} registro(s)
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 sm:px-6">Tipo de Cartão</th>
                    <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading && rmrData.cartoes.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Carregando tipos de cartões do banco de dados...
                      </td>
                    </tr>
                  ) : rmrData.cartoes.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Nenhum tipo de cartão cadastrado. Clique em &quot;+ Novo Tipo de Cartão&quot;.
                      </td>
                    </tr>
                  ) : (
                    rmrData.cartoes.map((cartao) => (
                      <tr key={cartao.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                          <div className="flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                              <CreditCard className="w-3.5 h-3.5" />
                            </span>
                            <span>{cartao.nome}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 sm:px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCartao(cartao)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                              title="Editar tipo de cartão"
                              aria-label="Editar tipo de cartão"
                            >
                              <Edit2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTarget({ kind: 'cartao', item: cartao })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                              title="Excluir tipo de cartão"
                              aria-label="Excluir tipo de cartão"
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
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Seção Órgãos */}
      {activeSection === 'orgaos' && (
        <Card variant="glass" className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base sm:text-lg text-slate-900">
                Órgãos Cadastrados
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                {rmrData.orgaos.length} registro(s)
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 sm:px-6">Órgão</th>
                    <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading && rmrData.orgaos.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Carregando órgãos do banco de dados...
                      </td>
                    </tr>
                  ) : rmrData.orgaos.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Nenhum órgão cadastrado. Clique em &quot;+ Novo Órgão&quot;.
                      </td>
                    </tr>
                  ) : (
                    rmrData.orgaos.map((orgao) => (
                      <tr key={orgao.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                          <div className="flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                              <Building2 className="w-3.5 h-3.5" />
                            </span>
                            <span>{orgao.nome}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 sm:px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditOrgao(orgao)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                              title="Editar órgão"
                              aria-label="Editar órgão"
                            >
                              <Edit2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTarget({ kind: 'orgao', item: orgao })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                              title="Excluir órgão"
                              aria-label="Excluir órgão"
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
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Seção Tipos de Serviços */}
      {activeSection === 'servicos' && (
        <Card variant="glass" className="overflow-hidden">
          <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base sm:text-lg text-slate-900">
                Tipos de Serviços Cadastrados
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                {rmrData.tiposServicos.length} registro(s)
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 sm:px-6">Tipo de Serviço</th>
                    <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading && rmrData.tiposServicos.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Carregando tipos de serviços do banco de dados...
                      </td>
                    </tr>
                  ) : rmrData.tiposServicos.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-8 text-center text-slate-500">
                        Nenhum tipo de serviço cadastrado. Clique em &quot;+ Novo Tipo de Serviço&quot;.
                      </td>
                    </tr>
                  ) : (
                    rmrData.tiposServicos.map((servico) => (
                      <tr key={servico.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                          <div className="flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                              <Wrench className="w-3.5 h-3.5" />
                            </span>
                            <span>{servico.nome}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 sm:px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditServico(servico)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                              title="Editar tipo de serviço"
                              aria-label="Editar tipo de serviço"
                            >
                              <Edit2 className="w-4 h-4" />
                              <span className="hidden md:inline font-medium">Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTarget({ kind: 'servico', item: servico })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                              title="Excluir tipo de serviço"
                              aria-label="Excluir tipo de serviço"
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
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Modal Cadastro / Edição de Tipo de Cartão */}
      <Modal
        isOpen={isCartaoModalOpen}
        onClose={() => !isSaving && setIsCartaoModalOpen(false)}
        title={editingCartao ? 'Editar Tipo de Cartão' : 'Novo Tipo de Cartão'}
        description={
          editingCartao
            ? 'Altere o nome do tipo de cartão selecionado.'
            : 'Informe o nome do tipo de cartão para cadastrar.'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveCartao} className="space-y-4" noValidate>
          {cartaoError && (
            <Alert type="error" onClose={() => setCartaoError(null)}>
              {cartaoError}
            </Alert>
          )}

          <Input
            label="Nome do Tipo de Cartão"
            placeholder="Ex: Ticket Log, Veloe, Prime..."
            value={cartaoNome}
            onChange={(e) => {
              setCartaoNome(e.target.value);
              if (cartaoError) setCartaoError(null);
            }}
            required
            autoFocus
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsCartaoModalOpen(false)}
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

      {/* Modal Cadastro / Edição de Órgão */}
      <Modal
        isOpen={isOrgaoModalOpen}
        onClose={() => !isSaving && setIsOrgaoModalOpen(false)}
        title={editingOrgao ? 'Editar Órgão' : 'Novo Órgão'}
        description={
          editingOrgao
            ? 'Altere o nome do órgão selecionado.'
            : 'Informe o nome do órgão para cadastrar.'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveOrgao} className="space-y-4" noValidate>
          {orgaoError && (
            <Alert type="error" onClose={() => setOrgaoError(null)}>
              {orgaoError}
            </Alert>
          )}

          <Input
            label="Nome do Órgão"
            placeholder="Ex: Prefeitura, Secretaria de Saúde..."
            value={orgaoNome}
            onChange={(e) => {
              setOrgaoNome(e.target.value);
              if (orgaoError) setOrgaoError(null);
            }}
            required
            autoFocus
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsOrgaoModalOpen(false)}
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

      {/* Modal Cadastro / Edição de Tipo de Serviço */}
      <Modal
        isOpen={isServicoModalOpen}
        onClose={() => !isSaving && setIsServicoModalOpen(false)}
        title={editingServico ? 'Editar Tipo de Serviço' : 'Novo Tipo de Serviço'}
        description={
          editingServico
            ? 'Altere o nome do tipo de serviço selecionado.'
            : 'Informe o nome do tipo de serviço para cadastrar.'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveServico} className="space-y-4" noValidate>
          {servicoError && (
            <Alert type="error" onClose={() => setServicoError(null)}>
              {servicoError}
            </Alert>
          )}

          <Input
            label="Nome do Tipo de Serviço"
            placeholder="Ex: Manutenção Preventiva, Corretiva, Revisão..."
            value={servicoNome}
            onChange={(e) => {
              setServicoNome(e.target.value);
              if (servicoError) setServicoError(null);
            }}
            required
            autoFocus
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsServicoModalOpen(false)}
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

      {/* Modal Cadastro / Edição de Cliente */}
      <Modal
        isOpen={isClienteModalOpen}
        onClose={() => !isSaving && setIsClienteModalOpen(false)}
        title={editingCliente ? 'Editar Cliente' : 'Novo Cliente'}
        description={
          editingCliente
            ? 'Atualize o nome, tipo de cartão e órgão do cliente.'
            : 'Informe o nome do cliente, o tipo de cartão e o órgão ao qual ele pertence.'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveCliente} className="space-y-4" noValidate>
          {clienteErrors.general && (
            <Alert
              type="error"
              onClose={() => setClienteErrors((prev) => ({ ...prev, general: undefined }))}
            >
              {clienteErrors.general}
            </Alert>
          )}

          <Input
            label="Nome do Cliente"
            placeholder="Informe o nome do cliente"
            value={clienteNome}
            onChange={(e) => {
              setClienteNome(e.target.value);
              if (clienteErrors.nome) {
                setClienteErrors((prev) => ({ ...prev, nome: undefined, general: undefined }));
              }
            }}
            error={clienteErrors.nome}
            required
            autoFocus
          />

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tipo de Cartão <span className="text-red-500">*</span>
            </label>
            <select
              value={clienteCartaoId}
              onChange={(e) => {
                setClienteCartaoId(e.target.value);
                if (clienteErrors.tipoCartaoId) {
                  setClienteErrors((prev) => ({
                    ...prev,
                    tipoCartaoId: undefined,
                    general: undefined,
                  }));
                }
              }}
              className={`w-full h-11 px-3 rounded-lg bg-white border text-sm text-slate-900 focus:outline-none focus:ring-2 transition-colors ${
                clienteErrors.tipoCartaoId
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-amber-500/20'
              }`}
              required
            >
              <option value="">Selecione o tipo de cartão...</option>
              {rmrData.cartoes.map((cartao) => (
                <option key={cartao.id} value={cartao.id}>
                  {cartao.nome}
                </option>
              ))}
            </select>
            {clienteErrors.tipoCartaoId && (
              <p className="mt-1 text-xs text-red-600">{clienteErrors.tipoCartaoId}</p>
            )}
            {rmrData.cartoes.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Nenhum tipo de cartão cadastrado ainda.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsClienteModalOpen(false);
                    setActiveSection('cartoes');
                  }}
                  className="font-semibold underline hover:text-amber-900"
                >
                  Cadastrar tipo de cartão
                </button>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Órgão <span className="text-red-500">*</span>
            </label>
            <select
              value={clienteOrgaoId}
              onChange={(e) => {
                setClienteOrgaoId(e.target.value);
                if (clienteErrors.orgaoId) {
                  setClienteErrors((prev) => ({
                    ...prev,
                    orgaoId: undefined,
                    general: undefined,
                  }));
                }
              }}
              className={`w-full h-11 px-3 rounded-lg bg-white border text-sm text-slate-900 focus:outline-none focus:ring-2 transition-colors ${
                clienteErrors.orgaoId
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-amber-500/20'
              }`}
              required
            >
              <option value="">Selecione o órgão...</option>
              {rmrData.orgaos.map((orgao) => (
                <option key={orgao.id} value={orgao.id}>
                  {orgao.nome}
                </option>
              ))}
            </select>
            {clienteErrors.orgaoId && (
              <p className="mt-1 text-xs text-red-600">{clienteErrors.orgaoId}</p>
            )}
            {rmrData.orgaos.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Nenhum órgão cadastrado ainda.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsClienteModalOpen(false);
                    setActiveSection('orgaos');
                  }}
                  className="font-semibold underline hover:text-amber-900"
                >
                  Cadastrar órgão
                </button>
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsClienteModalOpen(false)}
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
        isOpen={Boolean(deletingTarget)}
        onClose={() => !isDeleting && setDeletingTarget(null)}
        title={
          deletingTarget?.kind === 'cartao'
            ? 'Excluir Tipo de Cartão'
            : deletingTarget?.kind === 'orgao'
            ? 'Excluir Órgão'
            : deletingTarget?.kind === 'servico'
            ? 'Excluir Tipo de Serviço'
            : 'Excluir Cliente'
        }
        description="Confirmar a exclusão do registro selecionado."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Deseja realmente excluir{' '}
            <strong className="text-slate-900">&quot;{deletingTarget?.item.nome}&quot;</strong>?
            Esta ação é irreversível.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeletingTarget(null)}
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
