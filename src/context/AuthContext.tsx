import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  getSupabaseClient,
  clearLegacyLocalStorageData,
} from '../lib/supabase';
import type { UserProfile, LoginCredentials } from '../types/auth';

interface AuthContextType {
  user: UserProfile | null;
  sessionToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isConfigured: boolean;
  signIn: (credentials: LoginCredentials) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  loginAsDemo: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_STORAGE_KEY = 'rn_precificacao_auth_session_v1';

interface ResolvedSupabaseAccount {
  found: boolean;
  blocked?: boolean;
  user?: UserProfile;
  storedPassword?: string;
}

async function fetchManagedAccountFromSupabase(
  client: SupabaseClient,
  email: string
): Promise<ResolvedSupabaseAccount> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return { found: false };

  let managedUser: any = null;
  const { data: matchedRows, error: queryError } = await client
    .from('managed_users')
    .select('*')
    .ilike('email', cleanEmail)
    .limit(1);

  if (queryError) {
    throw new Error(queryError.message);
  }

  managedUser = Array.isArray(matchedRows) ? matchedRows[0] : null;

  if (!managedUser) {
    const { data: allRows, error: allErr } = await client.from('managed_users').select('*');
    if (allErr) {
      throw new Error(allErr.message);
    }
    if (Array.isArray(allRows)) {
      managedUser =
        allRows.find((u: any) => String(u?.email || '').trim().toLowerCase() === cleanEmail) || null;
    }
  }

  if (!managedUser) {
    return { found: false };
  }

  if (managedUser.status === 'bloqueado') {
    return { found: true, blocked: true };
  }

  let resolvedName = managedUser.profile_id === 'perfil-admin' ? 'Administrador Geral' : 'Usuário';
  let resolvedPermissions: string[] = [];
  let resolvedIsSystem = managedUser.profile_id === 'perfil-admin';

  if (managedUser.profile_id) {
    const { data: profData } = await client
      .from('profiles')
      .select('name, permissions, is_system')
      .eq('id', managedUser.profile_id)
      .maybeSingle();

    if (profData) {
      resolvedName = profData.name || resolvedName;
      resolvedPermissions = Array.isArray(profData.permissions) ? profData.permissions : [];
      resolvedIsSystem = Boolean(profData.is_system || managedUser.profile_id === 'perfil-admin');
    }
  }

  const profile: UserProfile = {
    id: managedUser.id,
    email: String(managedUser.email || '').trim(),
    fullName: managedUser.name,
    role: resolvedName,
    profileId: managedUser.profile_id,
    permissions: resolvedPermissions,
    isSystem: resolvedIsSystem,
    createdAt: managedUser.created_at || new Date().toISOString(),
  };

  return {
    found: true,
    blocked: false,
    user: profile,
    storedPassword: managedUser.password ? String(managedUser.password) : '',
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isConfigured, setIsConfigured] = useState<boolean>(() => isSupabaseConfigured());

  useEffect(() => {
    let isMounted = true;
    let authSubscription: { unsubscribe: () => void } | null = null;

    const initAuth = async () => {
      try {
        clearLegacyLocalStorageData();

        const client = await getSupabaseClient();
        if (!isMounted) return;
        setIsConfigured(Boolean(client));

        if (client) {
          const { data: listenerData } = client.auth.onAuthStateChange(async (_event, session) => {
            if (!isMounted) return;
            if (session?.user) {
              try {
                const account = await fetchManagedAccountFromSupabase(
                  client,
                  session.user.email || ''
                );
                if (!isMounted) return;
                if (account.found && account.blocked) {
                  await client.auth.signOut();
                  sessionStorage.removeItem(SESSION_STORAGE_KEY);
                  setUser(null);
                  setSessionToken(null);
                  return;
                }
                const resolvedUser: UserProfile =
                  account.found && account.user
                    ? account.user
                    : {
                        id: session.user.id,
                        email: session.user.email || '',
                        fullName:
                          session.user.user_metadata?.full_name ||
                          session.user.email?.split('@')[0],
                        role: session.user.user_metadata?.role || 'Usuário',
                        permissions: Array.isArray(session.user.user_metadata?.permissions)
                          ? session.user.user_metadata.permissions
                          : [],
                        isSystem: Boolean(session.user.user_metadata?.isSystem),
                        createdAt: session.user.created_at,
                      };
                sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(resolvedUser));
                setUser(resolvedUser);
                setSessionToken(session.access_token);
              } catch {
                // Keep existing state on transient error
              }
            } else {
              if (!sessionStorage.getItem(SESSION_STORAGE_KEY)) {
                setUser(null);
                setSessionToken(null);
              }
            }
          });
          authSubscription = listenerData?.subscription || null;

          // 1. Check active Supabase Auth session
          const { data: sessionData, error: sessionErr } = await client.auth.getSession();
          if (!sessionErr && sessionData?.session?.user && isMounted) {
            const authUser = sessionData.session.user;
            try {
              const account = await fetchManagedAccountFromSupabase(client, authUser.email || '');
              if (account.found && account.blocked) {
                await client.auth.signOut();
                sessionStorage.removeItem(SESSION_STORAGE_KEY);
                setIsLoading(false);
                return;
              }
              const resolvedUser: UserProfile =
                account.found && account.user
                  ? account.user
                  : {
                      id: authUser.id,
                      email: authUser.email || '',
                      fullName:
                        authUser.user_metadata?.full_name || authUser.email?.split('@')[0],
                      role: authUser.user_metadata?.role || 'Usuário',
                      permissions: Array.isArray(authUser.user_metadata?.permissions)
                        ? authUser.user_metadata.permissions
                        : [],
                      isSystem: Boolean(authUser.user_metadata?.isSystem),
                      createdAt: authUser.created_at,
                    };
              sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(resolvedUser));
              setUser(resolvedUser);
              setSessionToken(sessionData.session.access_token);
              setIsLoading(false);
              return;
            } catch {
              // Fall through to sessionStorage verification
            }
          }
        }

        // 2. Check active tab session in sessionStorage and re-validate against Supabase
        const cachedSessionRaw = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (cachedSessionRaw && isMounted) {
          try {
            const parsed: UserProfile = JSON.parse(cachedSessionRaw);
            if (parsed?.id && parsed?.email) {
              if (client) {
                try {
                  const account = await fetchManagedAccountFromSupabase(client, parsed.email);
                  if (!isMounted) return;
                  if (account.found) {
                    if (account.blocked) {
                      sessionStorage.removeItem(SESSION_STORAGE_KEY);
                      setUser(null);
                      setSessionToken(null);
                    } else if (account.user) {
                      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(account.user));
                      setUser(account.user);
                      setSessionToken('managed-user-session');
                    }
                  } else if (parsed.id === 'user-adm') {
                    setUser(parsed);
                    setSessionToken('master-admin-session');
                  } else {
                    // User removed from Supabase managed_users
                    sessionStorage.removeItem(SESSION_STORAGE_KEY);
                    setUser(null);
                    setSessionToken(null);
                  }
                } catch {
                  // On transient network error, preserve current tab session
                  setUser(parsed);
                  setSessionToken('managed-user-session');
                }
              } else {
                setUser(parsed);
                setSessionToken('auth-session-active');
              }
            } else {
              sessionStorage.removeItem(SESSION_STORAGE_KEY);
            }
          } catch {
            sessionStorage.removeItem(SESSION_STORAGE_KEY);
          }
        }
      } catch (err) {
        console.error('Erro ao verificar sessão:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    initAuth();

    return () => {
      isMounted = false;
      authSubscription?.unsubscribe();
    };
  }, []);

  const signIn = useCallback(
    async ({ email, password }: LoginCredentials): Promise<{ success: boolean; error?: string }> => {
      setIsLoading(true);
      const cleanEmail = email.trim().toLowerCase();

      if (!cleanEmail || !password) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Informe seu e-mail e senha para entrar.',
        };
      }

      try {
        clearLegacyLocalStorageData();
        const client = await getSupabaseClient();
        setIsConfigured(Boolean(client));

        if (client) {
          // 1. Validate against Supabase managed_users + profiles (authoritative cross-computer source)
          let account: ResolvedSupabaseAccount = { found: false };
          try {
            account = await fetchManagedAccountFromSupabase(client, cleanEmail);
          } catch (queryErr: any) {
            setIsLoading(false);
            return {
              success: false,
              error:
                'Não foi possível validar suas credenciais no banco de dados Supabase. Tente novamente.',
            };
          }

          if (account.found) {
            if (account.blocked) {
              setIsLoading(false);
              return {
                success: false,
                error: 'Este usuário está bloqueado. Contate o administrador.',
              };
            }

            const storedPassword = account.storedPassword || '';
            const passwordMatches =
              Boolean(storedPassword) &&
              (storedPassword === password || storedPassword.trim() === password.trim());

            if (passwordMatches && account.user) {
              sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(account.user));
              setUser(account.user);
              setSessionToken('managed-user-session');
              setIsLoading(false);
              return { success: true };
            }

            // Also attempt Supabase Auth signInWithPassword in case password is managed in auth.users
            const { data: authData, error: authErr } = await client.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
            if (!authErr && authData?.user && account.user) {
              sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(account.user));
              setUser(account.user);
              setSessionToken(authData.session?.access_token || 'managed-user-session');
              setIsLoading(false);
              return { success: true };
            }

            setIsLoading(false);
            return {
              success: false,
              error: 'E-mail ou senha incorretos.',
            };
          }

          // 2. Ensure master administrator works even if managed_users row hasn't been seeded yet
          if (cleanEmail === 'adm@rnprecificacao.com.br' && password === 'adm12345') {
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

            const masterAdminUser: UserProfile = {
              id: 'user-adm',
              email: 'adm@rnprecificacao.com.br',
              fullName: 'Administrador Geral',
              role: 'Administrador Geral',
              profileId: 'perfil-admin',
              isSystem: true,
              createdAt: new Date().toISOString(),
            };
            sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(masterAdminUser));
            setUser(masterAdminUser);
            setSessionToken('master-admin-session');
            setIsLoading(false);
            return { success: true };
          }

          // 3. Try Supabase Auth directly if user was registered in Supabase Auth
          const { data, error } = await client.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });

          if (error) {
            setIsLoading(false);
            let errorMessage = 'E-mail ou senha incorretos.';
            if (error.message.includes('Invalid login credentials')) {
              errorMessage = 'E-mail ou senha incorretos.';
            } else if (error.message.includes('Email not confirmed')) {
              errorMessage = 'E-mail ainda não confirmado. Verifique sua caixa de entrada.';
            } else if (error.message.includes('Too many requests')) {
              errorMessage = 'Muitas tentativas consecutivas. Aguarde alguns minutos.';
            } else if (error.message) {
              errorMessage = error.message;
            }
            return { success: false, error: errorMessage };
          }

          if (data.user) {
            const supabaseUserProfile: UserProfile = {
              id: data.user.id,
              email: data.user.email || cleanEmail,
              fullName: data.user.user_metadata?.full_name || cleanEmail.split('@')[0],
              role: data.user.user_metadata?.role || 'Usuário',
              permissions: Array.isArray(data.user.user_metadata?.permissions)
                ? data.user.user_metadata.permissions
                : [],
              isSystem: Boolean(data.user.user_metadata?.isSystem),
              createdAt: data.user.created_at,
            };
            sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(supabaseUserProfile));
            setUser(supabaseUserProfile);
            setSessionToken(data.session?.access_token || 'active-session');
            setIsLoading(false);
            return { success: true };
          }

          setIsLoading(false);
          return {
            success: false,
            error: 'E-mail ou senha incorretos.',
          };
        }

        // Offline/unconfigured fallback only when Supabase credentials are absent
        if (cleanEmail === 'adm@rnprecificacao.com.br' && password === 'adm12345') {
          const masterAdminUser: UserProfile = {
            id: 'user-adm',
            email: 'adm@rnprecificacao.com.br',
            fullName: 'Administrador Geral',
            role: 'Administrador Geral',
            profileId: 'perfil-admin',
            isSystem: true,
            createdAt: new Date().toISOString(),
          };
          sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(masterAdminUser));
          setUser(masterAdminUser);
          setSessionToken('master-admin-session');
          setIsLoading(false);
          return { success: true };
        }

        const loginRes = await fetch('/api/store/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        if (loginRes.ok) {
          const loginData = await loginRes.json();
          if (loginData?.success && loginData?.user) {
            sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(loginData.user));
            setUser(loginData.user);
            setSessionToken('server-store-session');
            setIsLoading(false);
            return { success: true };
          }
        } else if (loginRes.status === 403) {
          const errData = await loginRes.json().catch(() => ({}));
          setIsLoading(false);
          return {
            success: false,
            error: errData?.error || 'Este usuário está bloqueado. Contate o administrador.',
          };
        }

        setIsLoading(false);
        return {
          success: false,
          error: 'E-mail ou senha incorretos.',
        };
      } catch (err: any) {
        setIsLoading(false);
        return {
          success: false,
          error: err?.message || 'Ocorreu um erro inesperado ao conectar ao servidor.',
        };
      }
    },
    []
  );

  const loginAsDemo = useCallback(async () => {
    // Disabled
  }, []);

  const signOut = useCallback(async () => {
    setIsLoading(true);
    try {
      const client = await getSupabaseClient();
      if (client) {
        await client.auth.signOut();
      }
    } catch (err) {
      console.error('Erro ao encerrar sessão no Supabase:', err);
    } finally {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      clearLegacyLocalStorageData();
      setUser(null);
      setSessionToken(null);
      setIsLoading(false);
    }
  }, []);

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ success: boolean; error?: string; message?: string }> => {
      try {
        const client = await getSupabaseClient();
        if (!client) {
          return {
            success: false,
            error:
              'Serviço de recuperação por e-mail indisponível. Solicite a redefinição de senha ao administrador.',
          };
        }

        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });

        if (error) {
          return {
            success: false,
            error: 'Não foi possível enviar o e-mail de recuperação: ' + error.message,
          };
        }

        return {
          success: true,
          message: 'Instruções de recuperação foram enviadas para o seu e-mail.',
        };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'Erro ao solicitar redefinição de senha.',
        };
      }
    },
    []
  );

  const value = {
    user,
    sessionToken,
    isLoading,
    isAuthenticated: Boolean(user && sessionToken),
    isConfigured,
    signIn,
    signOut,
    sendPasswordReset,
    loginAsDemo,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider');
  }
  return context;
};
