import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ManagementProvider, useManagement } from './context/ManagementContext';
import { LoginPage } from './pages/LoginPage';
import { AppLayout } from './components/layout/AppLayout';
import { FullPageLoader } from './components/ui/Spinner';
import { WelcomeView } from './components/home/WelcomeView';
import { PerfisView } from './components/settings/PerfisView';
import { UsuariosView } from './components/settings/UsuariosView';
import { GestaoPrecosView } from './components/pricing/GestaoPrecosView';
import { OrcamentosView } from './components/pricing/OrcamentosView';
import { CadastroProdutosView } from './components/inventory/CadastroProdutosView';
import { MovimentacoesView } from './components/inventory/MovimentacoesView';
import { RelatoriosView } from './components/inventory/RelatoriosView';
import { RmrCadastroView } from './components/rmr/RmrCadastroView';
import { RmrLancamentosView } from './components/rmr/RmrLancamentosView';
import { RmrPainelView } from './components/rmr/RmrPainelView';
import { canUserAccessTab } from './utils/permissions';

const AppContent: React.FC = () => {
  const { user, isAuthenticated, isLoading, signOut } = useAuth();
  const { users, profiles, hasLoadedRemote } = useManagement();
  const [activeTab, setActiveTab] = useState<string>('inicio');

  useEffect(() => {
    if (!isAuthenticated) {
      setActiveTab('inicio');
      return;
    }
    if (hasLoadedRemote && user && user.id !== 'user-adm') {
      const cleanEmail = String(user.email || '').trim().toLowerCase();
      const matched = users.find(
        (u) =>
          u.id === user.id ||
          (cleanEmail && String(u.email || '').trim().toLowerCase() === cleanEmail)
      );
      if (matched && matched.status === 'bloqueado') {
        signOut();
        return;
      }
    }
    if (activeTab !== 'inicio' && !canUserAccessTab(user, users, profiles, activeTab)) {
      setActiveTab('inicio');
    }
  }, [isAuthenticated, activeTab, user, users, profiles, hasLoadedRemote, signOut]);

  if (isLoading) {
    return <FullPageLoader message="Carregando..." />;
  }

  // Unauthenticated view: Login Screen
  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const hasAccess = (tabId: string) => canUserAccessTab(user, users, profiles, tabId);
  const currentTabAuthorized = activeTab === 'inicio' || hasAccess(activeTab);

  // Authenticated workspace
  return (
    <AppLayout
      activeTab={currentTabAuthorized ? activeTab : 'inicio'}
      onSelectTab={(tabId) => {
        if (tabId === 'inicio' || hasAccess(tabId)) {
          setActiveTab(tabId);
        }
      }}
    >
      {(activeTab === 'inicio' || !currentTabAuthorized) && (
        <WelcomeView onSelectTab={(tabId) => hasAccess(tabId) && setActiveTab(tabId)} />
      )}
      {activeTab === 'gestao-precos-orcamentos' && hasAccess('gestao-precos-orcamentos') && (
        <OrcamentosView />
      )}
      {activeTab === 'gestao-precos' && hasAccess('gestao-precos') && <GestaoPrecosView />}
      {activeTab === 'gestao-estoque-produtos' && hasAccess('gestao-estoque-produtos') && (
        <CadastroProdutosView />
      )}
      {activeTab === 'gestao-estoque-movimentacoes' &&
        hasAccess('gestao-estoque-movimentacoes') && <MovimentacoesView />}
      {activeTab === 'gestao-estoque-relatorios' && hasAccess('gestao-estoque-relatorios') && (
        <RelatoriosView />
      )}
      {activeTab === 'rmr-cadastro' && hasAccess('rmr-cadastro') && (
        <RmrCadastroView />
      )}
      {activeTab === 'rmr-lancamentos' && hasAccess('rmr-lancamentos') && (
        <RmrLancamentosView />
      )}
      {activeTab === 'rmr-painel' && hasAccess('rmr-painel') && (
        <RmrPainelView />
      )}
      {activeTab === 'configuracoes-perfis' && hasAccess('configuracoes-perfis') && <PerfisView />}
      {activeTab === 'configuracoes-usuarios' && hasAccess('configuracoes-usuarios') && (
        <UsuariosView />
      )}
    </AppLayout>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <ManagementProvider>
        <AppContent />
      </ManagementProvider>
    </AuthProvider>
  );
}
