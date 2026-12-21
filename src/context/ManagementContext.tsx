import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { ProfileRole, ManagedUser, SidebarMainTab } from '../types/settings';
import {
  getSupabaseClient,
  DEFAULT_PARAMS_PROFILE_ID,
  RMR_DATA_PROFILE_ID,
  clearLegacyLocalStorageData,
} from '../lib/supabase';

// Central structure of the sidebar navigation with Abas and Sub-abas.
export const SIDEBAR_STRUCTURE: SidebarMainTab[] = [
  {
    id: 'configuracoes',
    name: 'Configurações',
    subTabs: [
      {
        id: 'configuracoes-perfis',
        name: 'Perfis',
      },
      {
        id: 'configuracoes-usuarios',
        name: 'Usuários',
      },
    ],
  },
  {
    id: 'gestao-precos',
    name: 'Gestão de Preços',
    subTabs: [
      {
        id: 'gestao-precos-orcamentos',
        name: 'Orçamentos',
      },
    ],
  },
  {
    id: 'gestao-estoque',
    name: 'Gestão de Estoque',
    subTabs: [
      {
        id: 'gestao-estoque-produtos',
        name: 'Cadastro de Produtos',
      },
      {
        id: 'gestao-estoque-movimentacoes',
        name: 'Movimentações',
      },
      {
        id: 'gestao-estoque-relatorios',
        name: 'Relatórios',
      },
    ],
  },
  {
    id: 'rmr',
    name: 'RMR',
    subTabs: [
      {
        id: 'rmr-cadastro',
        name: 'Cadastro',
      },
      {
        id: 'rmr-lancamentos',
        name: 'Lançamentos',
      },
      {
        id: 'rmr-painel',
        name: 'Painel',
      },
    ],
  },
];

const DEFAULT_ADMIN_PROFILE: ProfileRole = {
  id: 'perfil-admin',
  name: 'Administrador Geral',
  description: 'Acesso total a todas as abas e sub-abas.',
  permissions: [
    'gestao-precos-orcamentos',
    'configuracoes-perfis',
    'configuracoes-usuarios',
  ],
  isSystem: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const DEFAULT_ADMIN_USER: ManagedUser = {
  id: 'user-adm',
  name: 'Administrador Geral',
  email: 'adm@rnprecificacao.com.br',
  profileId: 'perfil-admin',
  status: 'ativo',
  createdAt: '2026-01-01T00:00:00.000Z',
};

export interface MutationResult {
  success: boolean;
  error?: string;
}

interface ManagementContextType {
  profiles: ProfileRole[];
  users: ManagedUser[];
  isLoading: boolean;
  hasLoadedRemote: boolean;
  sidebarStructure: SidebarMainTab[];
  reloadManagement: () => Promise<void>;
  addProfile: (name: string, description?: string) => Promise<MutationResult>;
  updateProfile: (id: string, data: Partial<ProfileRole>) => Promise<MutationResult>;
  deleteProfile: (id: string) => Promise<MutationResult>;
  toggleSubTabAccess: (profileId: string, subTabId: string) => Promise<MutationResult>;
  toggleMainTabAccess: (profileId: string, mainTabId: string) => Promise<MutationResult>;
  addUser: (user: Omit<ManagedUser, 'id' | 'createdAt'>) => Promise<MutationResult>;
  updateUser: (id: string, user: Partial<ManagedUser>) => Promise<MutationResult>;
  deleteUser: (id: string) => Promise<MutationResult>;
  toggleUserStatus: (id: string) => Promise<MutationResult>;
}

const ManagementContext = createContext<ManagementContextType | undefined>(undefined);

const mapProfileRow = (row: any): ProfileRole => ({
  id: String(row.id),
  name: String(row.name || ''),
  description: String(row.description || ''),
  permissions: Array.isArray(row.permissions) ? row.permissions : [],
  isSystem: Boolean(row.is_system),
  createdAt: row.created_at || new Date().toISOString(),
});

const mapUserRow = (row: any): ManagedUser => ({
  id: String(row.id),
  name: String(row.name || ''),
  email: String(row.email || '').trim(),
  profileId: String(row.profile_id || ''),
  status: row.status === 'bloqueado' ? 'bloqueado' : 'ativo',
  createdAt: row.created_at || new Date().toISOString(),
});

export const ManagementProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profiles, setProfiles] = useState<ProfileRole[]>([DEFAULT_ADMIN_PROFILE]);
  const [users, setUsers] = useState<ManagedUser[]>([DEFAULT_ADMIN_USER]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasLoadedRemote, setHasLoadedRemote] = useState<boolean>(false);

  const loadRemoteData = useCallback(async () => {
    try {
      clearLegacyLocalStorageData();
      const client = await getSupabaseClient();

      if (client) {
        // Seed default admin profile & user only if not present (never overwrite existing records)
        await client.from('profiles').upsert(
          {
            id: 'perfil-admin',
            name: 'Administrador Geral',
            description: 'Acesso total a todas as abas e sub-abas.',
            permissions: [
              'gestao-precos-orcamentos',
              'configuracoes-perfis',
              'configuracoes-usuarios',
            ],
            is_system: true,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );

        await client.from('managed_users').upsert(
          {
            id: 'user-adm',
            name: 'Administrador Geral',
            email: 'adm@rnprecificacao.com.br',
            password: 'adm12345',
            profile_id: 'perfil-admin',
            status: 'ativo',
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );

        const [profilesRes, usersRes] = await Promise.all([
          client.from('profiles').select('*').order('created_at', { ascending: true }),
          client
            .from('managed_users')
            .select('id, name, email, profile_id, status, created_at')
            .order('created_at', { ascending: true }),
        ]);

        if (!profilesRes.error && Array.isArray(profilesRes.data)) {
          const mappedProfiles = profilesRes.data
            .filter(
              (row: any) =>
                row &&
                row.id &&
                row.id !== DEFAULT_PARAMS_PROFILE_ID &&
                row.id !== RMR_DATA_PROFILE_ID &&
                row.id !== 'perfil-orcamentista'
            )
            .map(mapProfileRow);
          setProfiles(mappedProfiles);
        }

        if (!usersRes.error && Array.isArray(usersRes.data)) {
          const mappedUsers = usersRes.data
            .filter((row: any) => row && row.id && !['user-1', 'user-2'].includes(row.id))
            .map(mapUserRow);
          setUsers(mappedUsers);
        }

        setHasLoadedRemote(true);
        setIsLoading(false);
        return;
      }

      // Fallback to local server store only when Supabase is unconfigured
      const res = await fetch('/api/store', { cache: 'no-store' });
      if (res.ok) {
        const storeData = await res.json();
        if (Array.isArray(storeData.profiles)) {
          setProfiles(storeData.profiles);
        }
        if (Array.isArray(storeData.users)) {
          setUsers(
            storeData.users.map((u: any) => ({
              id: u.id,
              name: u.name,
              email: u.email,
              profileId: u.profileId,
              status: u.status === 'bloqueado' ? 'bloqueado' : 'ativo',
              createdAt: u.createdAt || new Date().toISOString(),
            }))
          );
        }
      }
      setHasLoadedRemote(true);
    } catch (err) {
      console.error('Erro ao carregar perfis e usuários:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadRemoteData();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('management-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          loadRemoteData();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'managed_users' }, () => {
          loadRemoteData();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadRemoteData();
    }, 5000);

    const onFocus = () => {
      loadRemoteData();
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
  }, [loadRemoteData]);

  const addProfile = async (name: string, description?: string): Promise<MutationResult> => {
    const newProfile: ProfileRole = {
      id: `perfil-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim(),
      description: description?.trim() || '',
      permissions: [],
      isSystem: false,
      createdAt: new Date().toISOString(),
    };

    const client = await getSupabaseClient();
    if (client) {
      const { data, error } = await client
        .from('profiles')
        .insert({
          id: newProfile.id,
          name: newProfile.name,
          description: newProfile.description,
          permissions: newProfile.permissions,
          is_system: false,
          created_at: newProfile.createdAt,
        })
        .select('*')
        .single();

      if (error) {
        return {
          success: false,
          error: `Erro ao salvar perfil no Supabase: ${error.message}`,
        };
      }

      const saved = data ? mapProfileRow(data) : newProfile;
      setProfiles((prev) => [...prev, saved]);
      return { success: true };
    }

    const next = [...profiles, newProfile];
    setProfiles(next);
    await fetch('/api/store/profiles', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profiles: next }),
    }).catch(() => {});
    return { success: true };
  };

  const updateProfile = async (
    id: string,
    data: Partial<ProfileRole>
  ): Promise<MutationResult> => {
    const client = await getSupabaseClient();
    if (client) {
      const updatePayload: Record<string, any> = {};
      if (data.name !== undefined) updatePayload.name = data.name.trim();
      if (data.description !== undefined) updatePayload.description = data.description;
      if (data.permissions !== undefined) updatePayload.permissions = data.permissions;

      const { error } = await client.from('profiles').update(updatePayload).eq('id', id);
      if (error) {
        return {
          success: false,
          error: `Erro ao atualizar perfil no Supabase: ${error.message}`,
        };
      }
    }

    const next = profiles.map((item) => (item.id === id ? { ...item, ...data } : item));
    setProfiles(next);

    if (!client) {
      await fetch('/api/store/profiles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: next }),
      }).catch(() => {});
    }
    return { success: true };
  };

  const deleteProfile = async (id: string): Promise<MutationResult> => {
    const target = profiles.find((p) => p.id === id);
    if (target?.isSystem || id === 'perfil-admin') {
      return {
        success: false,
        error: 'O perfil padrão de Administrador não pode ser removido.',
      };
    }

    const client = await getSupabaseClient();
    if (client) {
      const { data: linkedUsers, error: checkErr } = await client
        .from('managed_users')
        .select('id')
        .eq('profile_id', id)
        .limit(1);

      if (checkErr) {
        return {
          success: false,
          error: `Erro ao verificar vínculos do perfil: ${checkErr.message}`,
        };
      }

      if (Array.isArray(linkedUsers) && linkedUsers.length > 0) {
        return {
          success: false,
          error: 'Este perfil possui colaboradores vinculados e não pode ser excluído.',
        };
      }

      const { error } = await client.from('profiles').delete().eq('id', id);
      if (error) {
        return {
          success: false,
          error: `Erro ao excluir perfil no Supabase: ${error.message}`,
        };
      }
    } else {
      const isUsed = users.some((u) => u.profileId === id);
      if (isUsed) {
        return {
          success: false,
          error: 'Este perfil possui colaboradores vinculados e não pode ser excluído.',
        };
      }
    }

    const next = profiles.filter((p) => p.id !== id);
    setProfiles(next);

    if (!client) {
      await fetch('/api/store/profiles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: next }),
      }).catch(() => {});
    }

    return { success: true };
  };

  const toggleSubTabAccess = async (
    profileId: string,
    subTabId: string
  ): Promise<MutationResult> => {
    const targetProfile = profiles.find((p) => p.id === profileId);
    if (!targetProfile) {
      return { success: false, error: 'Perfil não encontrado.' };
    }

    const hasAccess = targetProfile.permissions.includes(subTabId);
    const newPermissions = hasAccess
      ? targetProfile.permissions.filter((id) => id !== subTabId)
      : [...targetProfile.permissions, subTabId];

    const client = await getSupabaseClient();
    if (client) {
      const { error } = await client
        .from('profiles')
        .update({ permissions: newPermissions })
        .eq('id', profileId);

      if (error) {
        return {
          success: false,
          error: `Erro ao atualizar permissões no Supabase: ${error.message}`,
        };
      }
    }

    const next = profiles.map((p) =>
      p.id === profileId ? { ...p, permissions: newPermissions } : p
    );
    setProfiles(next);

    if (!client) {
      await fetch('/api/store/profiles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: next }),
      }).catch(() => {});
    }
    return { success: true };
  };

  const toggleMainTabAccess = async (
    profileId: string,
    mainTabId: string
  ): Promise<MutationResult> => {
    const mainTab = SIDEBAR_STRUCTURE.find((m) => m.id === mainTabId);
    const targetProfile = profiles.find((p) => p.id === profileId);
    if (!mainTab || !targetProfile) {
      return { success: false, error: 'Perfil ou aba não encontrados.' };
    }

    let newPermissions: string[];
    if (mainTab.subTabs.length === 0) {
      const hasAccess = targetProfile.permissions.includes(mainTabId);
      newPermissions = hasAccess
        ? targetProfile.permissions.filter((id) => id !== mainTabId)
        : [...targetProfile.permissions, mainTabId];
    } else {
      const subTabIds = mainTab.subTabs.map((s) => s.id);
      const allEnabled = subTabIds.every((id) => targetProfile.permissions.includes(id));
      newPermissions = allEnabled
        ? targetProfile.permissions.filter((id) => !subTabIds.includes(id))
        : Array.from(new Set([...targetProfile.permissions, ...subTabIds]));
    }

    const client = await getSupabaseClient();
    if (client) {
      const { error } = await client
        .from('profiles')
        .update({ permissions: newPermissions })
        .eq('id', profileId);

      if (error) {
        return {
          success: false,
          error: `Erro ao atualizar permissões no Supabase: ${error.message}`,
        };
      }
    }

    const next = profiles.map((p) =>
      p.id === profileId ? { ...p, permissions: newPermissions } : p
    );
    setProfiles(next);

    if (!client) {
      await fetch('/api/store/profiles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profiles: next }),
      }).catch(() => {});
    }
    return { success: true };
  };

  const addUser = async (
    userData: Omit<ManagedUser, 'id' | 'createdAt'>
  ): Promise<MutationResult> => {
    const cleanEmail = userData.email.trim().toLowerCase();
    const newUserId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const createdAt = new Date().toISOString();

    const client = await getSupabaseClient();
    if (client) {
      // 1. Check duplicate email directly in Supabase
      const { data: existingRows, error: checkErr } = await client
        .from('managed_users')
        .select('id, email')
        .ilike('email', cleanEmail)
        .limit(1);

      if (checkErr) {
        return {
          success: false,
          error: `Erro ao validar e-mail no Supabase: ${checkErr.message}`,
        };
      }

      if (Array.isArray(existingRows) && existingRows.length > 0) {
        return {
          success: false,
          error: 'Já existe um usuário cadastrado com este e-mail.',
        };
      }

      // 2. Ensure assigned profile exists in Supabase profiles (satisfies FK constraint)
      const assignedProfile = profiles.find((p) => p.id === userData.profileId);
      if (assignedProfile) {
        const { error: profErr } = await client.from('profiles').upsert(
          {
            id: assignedProfile.id,
            name: assignedProfile.name,
            description: assignedProfile.description || '',
            permissions: assignedProfile.permissions || [],
            is_system: Boolean(assignedProfile.isSystem),
            created_at: assignedProfile.createdAt || createdAt,
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );
        if (profErr) {
          return {
            success: false,
            error: `Erro ao validar perfil no Supabase: ${profErr.message}`,
          };
        }
      }

      // 3. Insert user directly into Supabase managed_users
      const { data, error } = await client
        .from('managed_users')
        .insert({
          id: newUserId,
          name: userData.name.trim(),
          email: cleanEmail,
          password: userData.password || null,
          profile_id: userData.profileId,
          status: userData.status,
          created_at: createdAt,
        })
        .select('id, name, email, profile_id, status, created_at')
        .single();

      if (error) {
        return {
          success: false,
          error: `Erro ao salvar usuário no Supabase: ${error.message}`,
        };
      }

      const savedUser = data
        ? mapUserRow(data)
        : {
            id: newUserId,
            name: userData.name.trim(),
            email: cleanEmail,
            profileId: userData.profileId,
            status: userData.status,
            createdAt,
          };

      setUsers((prev) => [...prev, savedUser]);
      return { success: true };
    }

    const newUser: ManagedUser = {
      id: newUserId,
      name: userData.name.trim(),
      email: cleanEmail,
      password: userData.password,
      profileId: userData.profileId,
      status: userData.status,
      createdAt,
    };
    const next = [...users, newUser];
    setUsers(next.map(({ password: _pw, ...rest }) => rest));
    await fetch('/api/store/users', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ users: next }),
    }).catch(() => {});
    return { success: true };
  };

  const updateUser = async (
    id: string,
    userData: Partial<ManagedUser>
  ): Promise<MutationResult> => {
    const cleanEmail = userData.email !== undefined ? userData.email.trim().toLowerCase() : undefined;

    const client = await getSupabaseClient();
    if (client) {
      if (cleanEmail) {
        const { data: existingRows, error: checkErr } = await client
          .from('managed_users')
          .select('id')
          .ilike('email', cleanEmail)
          .neq('id', id)
          .limit(1);

        if (checkErr) {
          return {
            success: false,
            error: `Erro ao validar e-mail no Supabase: ${checkErr.message}`,
          };
        }

        if (Array.isArray(existingRows) && existingRows.length > 0) {
          return {
            success: false,
            error: 'Já existe outro usuário cadastrado com este e-mail.',
          };
        }
      }

      const assignedProfile = profiles.find((p) => p.id === userData.profileId);
      if (assignedProfile) {
        await client.from('profiles').upsert(
          {
            id: assignedProfile.id,
            name: assignedProfile.name,
            description: assignedProfile.description || '',
            permissions: assignedProfile.permissions || [],
            is_system: Boolean(assignedProfile.isSystem),
            created_at: assignedProfile.createdAt || new Date().toISOString(),
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );
      }

      const updatePayload: Record<string, any> = {};
      if (userData.name !== undefined) updatePayload.name = userData.name.trim();
      if (cleanEmail !== undefined) updatePayload.email = cleanEmail;
      if (userData.password !== undefined && userData.password.trim()) {
        updatePayload.password = userData.password.trim();
      }
      if (userData.profileId !== undefined) updatePayload.profile_id = userData.profileId;
      if (userData.status !== undefined) updatePayload.status = userData.status;

      const { data, error } = await client
        .from('managed_users')
        .update(updatePayload)
        .eq('id', id)
        .select('id, name, email, profile_id, status, created_at')
        .single();

      if (error) {
        return {
          success: false,
          error: `Erro ao atualizar usuário no Supabase: ${error.message}`,
        };
      }

      const updatedUser = data ? mapUserRow(data) : undefined;
      setUsers((prev) =>
        prev.map((item) =>
          item.id === id
            ? updatedUser || {
                ...item,
                ...userData,
                email: cleanEmail ?? item.email,
              }
            : item
        )
      );
      return { success: true };
    }

    const next = users.map((item) =>
      item.id === id
        ? {
            ...item,
            ...userData,
            email: cleanEmail ?? item.email,
          }
        : item
    );
    setUsers(next);
    await fetch('/api/store/users', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ users: next }),
    }).catch(() => {});
    return { success: true };
  };

  const deleteUser = async (id: string): Promise<MutationResult> => {
    const client = await getSupabaseClient();
    if (client) {
      const { error } = await client.from('managed_users').delete().eq('id', id);
      if (error) {
        return {
          success: false,
          error: `Erro ao excluir usuário no Supabase: ${error.message}`,
        };
      }
    }

    const next = users.filter((u) => u.id !== id);
    setUsers(next);

    if (!client) {
      await fetch('/api/store/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: next }),
      }).catch(() => {});
    }
    return { success: true };
  };

  const toggleUserStatus = async (id: string): Promise<MutationResult> => {
    const target = users.find((u) => u.id === id);
    if (!target) {
      return { success: false, error: 'Usuário não encontrado.' };
    }

    const nextStatus: 'ativo' | 'bloqueado' = target.status === 'ativo' ? 'bloqueado' : 'ativo';
    const client = await getSupabaseClient();
    if (client) {
      const { error } = await client
        .from('managed_users')
        .update({ status: nextStatus })
        .eq('id', id);

      if (error) {
        return {
          success: false,
          error: `Erro ao atualizar status no Supabase: ${error.message}`,
        };
      }
    }

    const next = users.map((item) =>
      item.id === id ? { ...item, status: nextStatus } : item
    );
    setUsers(next);

    if (!client) {
      await fetch('/api/store/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: next }),
      }).catch(() => {});
    }
    return { success: true };
  };

  return (
    <ManagementContext.Provider
      value={{
        profiles,
        users,
        isLoading,
        hasLoadedRemote,
        sidebarStructure: SIDEBAR_STRUCTURE,
        reloadManagement: loadRemoteData,
        addProfile,
        updateProfile,
        deleteProfile,
        toggleSubTabAccess,
        toggleMainTabAccess,
        addUser,
        updateUser,
        deleteUser,
        toggleUserStatus,
      }}
    >
      {children}
    </ManagementContext.Provider>
  );
};

export const useManagement = () => {
  const context = useContext(ManagementContext);
  if (!context) {
    throw new Error('useManagement deve ser utilizado dentro de ManagementProvider');
  }
  return context;
};
