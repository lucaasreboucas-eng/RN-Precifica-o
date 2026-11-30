import React, { useState, useEffect, useCallback } from 'react';
import { Package, Plus, Edit2, Trash2, Hash } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/Alert';
import type { Produto } from '../../types/estoque';
import { getSupabaseClient, clearLegacyLocalStorageData } from '../../lib/supabase';

const mapProdutoRow = (row: any): Produto => ({
  id: String(row.id),
  codigo: String(row.codigo || ''),
  descricao: String(row.descricao || ''),
  createdAt: row.created_at || new Date().toISOString(),
  updatedAt: row.updated_at || undefined,
});

export const CadastroProdutosView: React.FC = () => {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modal de Cadastro / Edição
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingProduto, setEditingProduto] = useState<Produto | null>(null);
  const [codigo, setCodigo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    codigo?: string;
    descricao?: string;
    general?: string;
  }>({});
  const [isSaving, setIsSaving] = useState(false);

  // Modal de Exclusão
  const [deletingProduto, setDeletingProduto] = useState<Produto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProdutos = useCallback(async () => {
    try {
      clearLegacyLocalStorageData();
      const client = await getSupabaseClient();

      if (client) {
        const { data, error } = await client
          .from('produtos')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          const mappedRemote = data.filter((row: any) => row && row.id).map(mapProdutoRow);
          setProdutos((prev) =>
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
        if (Array.isArray(data.produtos)) {
          setProdutos(data.produtos);
        }
      }
    } catch (err) {
      console.error('Erro ao carregar produtos:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadProdutos();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('produtos-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'produtos' }, () => {
          loadProdutos();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadProdutos();
    }, 4000);

    const onFocus = () => {
      loadProdutos();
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
  }, [loadProdutos]);

  const handleOpenCreateModal = () => {
    setEditingProduto(null);
    setCodigo('');
    setDescricao('');
    setFieldErrors({});
    setIsFormModalOpen(true);
  };

  const handleOpenEditModal = (produto: Produto) => {
    setEditingProduto(produto);
    setCodigo(produto.codigo);
    setDescricao(produto.descricao);
    setFieldErrors({});
    setIsFormModalOpen(true);
  };

  const handleCloseFormModal = () => {
    if (isSaving) return;
    setIsFormModalOpen(false);
    setEditingProduto(null);
    setCodigo('');
    setDescricao('');
    setFieldErrors({});
  };

  const handleSaveProduto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const trimmedCodigo = codigo.trim();
    const trimmedDescricao = descricao.trim();

    const errors: { codigo?: string; descricao?: string; general?: string } = {};
    if (!trimmedCodigo) {
      errors.codigo = 'Informe o código do produto.';
    }
    if (!trimmedDescricao) {
      errors.descricao = 'Informe a descrição do produto.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors({
        ...errors,
        general: 'Preencha todos os campos obrigatórios antes de salvar.',
      });
      return;
    }

    const now = new Date().toISOString();
    const produtoToSave: Produto = editingProduto
      ? {
          ...editingProduto,
          codigo: trimmedCodigo,
          descricao: trimmedDescricao,
          updatedAt: now,
        }
      : {
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          codigo: trimmedCodigo,
          descricao: trimmedDescricao,
          createdAt: now,
          updatedAt: now,
        };

    setIsSaving(true);
    setErrorMessage(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const { data, error } = await client
          .from('produtos')
          .upsert(
            {
              id: produtoToSave.id,
              codigo: produtoToSave.codigo,
              descricao: produtoToSave.descricao,
              created_at: produtoToSave.createdAt || now,
              updated_at: produtoToSave.updatedAt || now,
            },
            { onConflict: 'id' }
          )
          .select('*')
          .single();

        if (error) {
          setFieldErrors({
            general: `Erro ao salvar produto no Supabase: ${error.message}`,
          });
          return;
        }

        const persisted = data ? mapProdutoRow(data) : produtoToSave;
        setProdutos((prev) => {
          const exists = prev.some((it) => it.id === persisted.id);
          return exists
            ? prev.map((it) => (it.id === persisted.id ? persisted : it))
            : [persisted, ...prev];
        });
      } else {
        await fetch('/api/store/produtos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ produto: produtoToSave }),
        });

        setProdutos((prev) => {
          const exists = prev.some((it) => it.id === produtoToSave.id);
          return exists
            ? prev.map((it) => (it.id === produtoToSave.id ? produtoToSave : it))
            : [produtoToSave, ...prev];
        });
      }

      setIsFormModalOpen(false);
      setEditingProduto(null);
      setCodigo('');
      setDescricao('');
      setFieldErrors({});

      setFeedbackMessage(
        editingProduto
          ? `Produto "${produtoToSave.descricao}" atualizado com sucesso!`
          : `Produto "${produtoToSave.descricao}" cadastrado com sucesso!`
      );
      setTimeout(() => setFeedbackMessage(null), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingProduto || isDeleting) return;
    const idToDelete = deletingProduto.id;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const client = await getSupabaseClient();
      if (client) {
        const { error } = await client.from('produtos').delete().eq('id', idToDelete);
        if (error) {
          setErrorMessage(`Erro ao excluir produto no Supabase: ${error.message}`);
          setDeletingProduto(null);
          return;
        }
      } else {
        await fetch(`/api/store/produtos/${encodeURIComponent(idToDelete)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: idToDelete }),
        }).catch(() => {});
      }

      setProdutos((prev) => prev.filter((item) => item.id !== idToDelete));
      setDeletingProduto(null);
      setFeedbackMessage('Produto excluído com sucesso.');
      setTimeout(() => setFeedbackMessage(null), 3000);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header com botão "+ Novo Produto" */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <Package className="w-5 h-5" />
            </div>
            <span>Cadastro de Produtos</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Gestão de Estoque · Registro e manutenção do catálogo de produtos.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={handleOpenCreateModal}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Novo Produto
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

      {/* Tabela de Produtos Cadastrados */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base sm:text-lg text-slate-900">
              Produtos Cadastrados
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {produtos.length} registro(s)
            </span>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 sm:px-6">Código do Produto</th>
                  <th className="py-3.5 px-4 sm:px-6">Descrição do Produto</th>
                  <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading && produtos.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      Carregando produtos do banco de dados...
                    </td>
                  </tr>
                ) : produtos.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      Nenhum produto cadastrado. Clique em &quot;+ Novo Produto&quot;.
                    </td>
                  </tr>
                ) : (
                  produtos.map((produto) => (
                    <tr
                      key={produto.id}
                      className="hover:bg-slate-50/80 transition-colors group"
                    >
                      {/* Código do Produto */}
                      <td className="py-3.5 px-4 sm:px-6 font-mono font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                            <Hash className="w-3.5 h-3.5" />
                          </span>
                          <span>{produto.codigo}</span>
                        </div>
                      </td>

                      {/* Descrição do Produto */}
                      <td className="py-3.5 px-4 sm:px-6 text-slate-800 font-medium">
                        {produto.descricao}
                      </td>

                      {/* Ações: Editar / Excluir */}
                      <td className="py-3.5 px-4 sm:px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(produto)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1 text-xs"
                            title="Editar produto"
                            aria-label="Editar produto"
                          >
                            <Edit2 className="w-4 h-4" />
                            <span className="hidden md:inline font-medium">Editar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeletingProduto(produto)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1 text-xs"
                            title="Excluir produto"
                            aria-label="Excluir produto"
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

      {/* Modal de Cadastro / Edição de Produto */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={handleCloseFormModal}
        title={editingProduto ? 'Editar Produto' : 'Novo Produto'}
        description={
          editingProduto
            ? 'Altere as informações do produto selecionado.'
            : 'Preencha os campos abaixo para cadastrar um novo produto.'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveProduto} className="space-y-4" noValidate>
          {fieldErrors.general && (
            <Alert
              type="error"
              onClose={() => setFieldErrors((prev) => ({ ...prev, general: undefined }))}
            >
              {fieldErrors.general}
            </Alert>
          )}

          <Input
            label="Código do Produto"
            placeholder="Ex: PRD-001"
            value={codigo}
            onChange={(e) => {
              setCodigo(e.target.value);
              if (fieldErrors.codigo) {
                setFieldErrors((prev) => ({ ...prev, codigo: undefined, general: undefined }));
              }
            }}
            error={fieldErrors.codigo}
            required
          />

          <Input
            label="Descrição do Produto"
            placeholder="Informe o nome ou a descrição do produto"
            value={descricao}
            onChange={(e) => {
              setDescricao(e.target.value);
              if (fieldErrors.descricao) {
                setFieldErrors((prev) => ({ ...prev, descricao: undefined, general: undefined }));
              }
            }}
            error={fieldErrors.descricao}
            required
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              onClick={handleCloseFormModal}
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
        isOpen={Boolean(deletingProduto)}
        onClose={() => !isDeleting && setDeletingProduto(null)}
        title="Excluir Produto"
        description="Confirmar a exclusão do produto."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Deseja realmente excluir o produto{' '}
            <strong className="text-amber-700 font-mono">
              {deletingProduto?.codigo}
            </strong>{' '}
            —{' '}
            <strong className="text-slate-900">
              {deletingProduto?.descricao}
            </strong>
            ? Esta ação é irreversível.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeletingProduto(null)}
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
