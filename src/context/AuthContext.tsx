import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured, getSupabaseClient } from '../lib/supabase';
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const isConfigured = isSupabaseConfigured();

  // Load existing session on initial mount
  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      try {
        // Clear any old persistent session keys from localStorage
        try {
          localStorage.removeItem('rn_precificacao_auth_session_v1');
          localStorage.removeItem('rn_precificacao_demo_session');
          Object.keys(localStorage).forEach((k) => {
            if (k.startsWith('sb-') || k.includes('supabase.auth')) {
              localStorage.removeItem(k);
            }
          });
        } catch {}

        if (isConfigured && supabase) {
          const { data, error } = await supabase.auth.getSession();
          if (!error && data?.session?.user && isMounted) {
            setUser({
              id: data.session.user.id,
              email: data.session.user.email || '',
              fullName: data.session.user.user_metadata?.full_name || data.session.user.email?.split('@')[0],
              role: 'Administrador',
              createdAt: data.session.user.created_at,
            });
            setSessionToken(data.session.access_token);
            setIsLoading(false);
            return;
          }
        }

        // Check active session in sessionStorage (cleared automatically when window/page is closed)
        const cachedSessionUser = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (cachedSessionUser && isMounted) {
          try {
            const parsed = JSON.parse(cachedSessionUser);
            if (parsed?.id && parsed?.email) {
              setUser(parsed);
              setSessionToken('auth-session-active');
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

    checkSession();

    // Setup Supabase auth state listener if client is configured
    if (isConfigured && supabase) {
      const { data: authListener } = supabase.auth.onAuthStateChange(
        (_event, session) => {
          if (session?.user) {
            setUser({
              id: session.user.id,
              email: session.user.email || '',
              fullName: session.user.user_metadata?.full_name || session.user.email?.split('@')[0],
              role: 'Administrador',
              createdAt: session.user.created_at,
            });
            setSessionToken(session.access_token);
          } else {
            // User signed out in Supabase
            if (!sessionStorage.getItem(SESSION_STORAGE_KEY)) {
              setUser(null);
              setSessionToken(null);
            }
          }
          setIsLoading(false);
        }
      );

      return () => {
        isMounted = false;
        authListener?.subscription.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
    };
  }, [isConfigured]);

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
        // 1. Check master general user adm@rnprecificacao.com.br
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
          localStorage.removeItem('rn_precificacao_auth_session_v1');
          setUser(masterAdminUser);
          setSessionToken('master-admin-session');
          setIsLoading(false);
          return { success: true };
        }

        // 2. Check Backend Server Store (/api/store/login) for cross-device users
        try {
          const loginRes = await fetch('/api/store/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmail, password }),
          });
          if (loginRes.ok) {
            const loginData = await loginRes.json();
            if (loginData?.success && loginData?.user) {
              sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(loginData.user));
              localStorage.removeItem('rn_precificacao_auth_session_v1');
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
        } catch {
          // continue to Supabase or local fallback if server request fails
        }

        const resolveLocalProfile = (
          profileId?: string
        ): { name?: string; permissions?: string[]; isSystem?: boolean } | undefined => {
          if (!profileId) return undefined;
          try {
            const rawProfiles = localStorage.getItem('rn_precificacao_profiles_prod_v1');
            if (rawProfiles) {
              const parsedProfiles = JSON.parse(rawProfiles);
              if (Array.isArray(parsedProfiles)) {
                const matched = parsedProfiles.find((p: any) => p && p.id === profileId);
                if (matched) {
                  return {
                    name: matched.name,
                    permissions: Array.isArray(matched.permissions) ? matched.permissions : [],
                    isSystem: Boolean(matched.isSystem || matched.id === 'perfil-admin'),
                  };
                }
              }
            }
          } catch {}
          return profileId === 'perfil-admin'
            ? { name: 'Administrador Geral', isSystem: true }
            : undefined;
        };

        // 3. Check Supabase managed_users table if configured
        const client = supabase || (await getSupabaseClient());
        if (client) {
          let managedUser: any = null;
          const { data: managedUsers } = await client
            .from('managed_users')
            .select('*')
            .ilike('email', cleanEmail)
            .limit(1);

          managedUser = Array.isArray(managedUsers) ? managedUsers[0] : null;

          if (!managedUser) {
            const { data: allManagedUsers } = await client
              .from('managed_users')
              .select('*');
            if (Array.isArray(allManagedUsers)) {
              managedUser =
                allManagedUsers.find(
                  (u: any) => String(u?.email || '').trim().toLowerCase() === cleanEmail
                ) || null;
            }
          }

          if (managedUser) {
            if (managedUser.status === 'bloqueado') {
              setIsLoading(false);
              return {
                success: false,
                error: 'Este usuário está bloqueado. Contate o administrador.',
              };
            }

            const storedPassword = String(managedUser.password || '');
            const passwordMatches =
              Boolean(storedPassword) &&
              (storedPassword === password || storedPassword.trim() === password.trim());

            if (passwordMatches) {
              let resolvedProfile = resolveLocalProfile(managedUser.profile_id);
              if (managedUser.profile_id) {
                try {
                  const { data: profData } = await client
                    .from('profiles')
                    .select('name, permissions, is_system')
                    .eq('id', managedUser.profile_id)
                    .maybeSingle();
                  if (profData) {
                    resolvedProfile = {
                      name: profData.name,
                      permissions: Array.isArray(profData.permissions) ? profData.permissions : [],
                      isSystem: Boolean(profData.is_system || managedUser.profile_id === 'perfil-admin'),
                    };
                  }
                } catch {}
              }

              const authenticatedManagedUser: UserProfile = {
                id: managedUser.id,
                email: String(managedUser.email || '').trim(),
                fullName: managedUser.name,
                role: resolvedProfile?.name || 'Usuário',
                profileId: managedUser.profile_id,
                permissions: resolvedProfile?.permissions ?? [],
                isSystem: Boolean(resolvedProfile?.isSystem || managedUser.profile_id === 'perfil-admin'),
                createdAt: managedUser.created_at || new Date().toISOString(),
              };
              sessionStorage.setItem(
                SESSION_STORAGE_KEY,
                JSON.stringify(authenticatedManagedUser)
              );
              localStorage.removeItem('rn_precificacao_auth_session_v1');
              setUser(authenticatedManagedUser);
              setSessionToken('managed-user-session');
              setIsLoading(false);
              return { success: true };
            }
          }
        }

        // 4. Check local storage managed users (before falling back to Supabase Auth)
        try {
          const savedUsersRaw = localStorage.getItem('rn_precificacao_users_prod_v1');
          if (savedUsersRaw) {
            const savedUsers = JSON.parse(savedUsersRaw);
            const matchedLocalUser = Array.isArray(savedUsers)
              ? savedUsers.find(
                  (u: any) => String(u?.email || '').trim().toLowerCase() === cleanEmail
                )
              : null;
            if (matchedLocalUser) {
              if (matchedLocalUser.status === 'bloqueado') {
                setIsLoading(false);
                return {
                  success: false,
                  error: 'Este usuário está bloqueado. Contate o administrador.',
                };
              }
              if (matchedLocalUser.password && matchedLocalUser.password === password) {
                const resolvedProfile = resolveLocalProfile(matchedLocalUser.profileId);

                const localUserData: UserProfile = {
                  id: matchedLocalUser.id,
                  email: String(matchedLocalUser.email || '').trim(),
                  fullName: matchedLocalUser.name,
                  role: resolvedProfile?.name || 'Usuário',
                  profileId: matchedLocalUser.profileId,
                  permissions: resolvedProfile?.permissions ?? [],
                  isSystem: Boolean(resolvedProfile?.isSystem || matchedLocalUser.profileId === 'perfil-admin'),
                  createdAt: matchedLocalUser.createdAt || new Date().toISOString(),
                };
                sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(localUserData));
                localStorage.removeItem('rn_precificacao_auth_session_v1');
                setUser(localUserData);
                setSessionToken('auth-session-active');

                // Sync local users/profiles to backend store in background
                try {
                  const rawProfiles = localStorage.getItem('rn_precificacao_profiles_prod_v1');
                  fetch('/api/store/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      users: savedUsers,
                      profiles: rawProfiles ? JSON.parse(rawProfiles) : undefined,
                    }),
                  }).catch(() => {});
                } catch {}

                setIsLoading(false);
                return { success: true };
              } else {
                setIsLoading(false);
                return { success: false, error: 'E-mail ou senha incorretos.' };
              }
            }
          }
        } catch {
          // ignore parse error
        }

        // 5. Try Supabase Auth if user was not found in managed_users or localStorage
        if (client) {
          const { data, error } = await client.auth.signInWithPassword({
            email: email.trim(),
            password,
          });

          if (error) {
            setIsLoading(false);
            let errorMessage = 'Falha ao autenticar. Verifique suas credenciais.';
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
              email: data.user.email || email,
              fullName: data.user.user_metadata?.full_name || email.split('@')[0],
              role: 'Administrador Geral',
              createdAt: data.user.created_at,
            };
            sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(supabaseUserProfile));
            localStorage.removeItem('rn_precificacao_auth_session_v1');
            setUser(supabaseUserProfile);
            setSessionToken(data.session?.access_token || 'active-session');
            setIsLoading(false);
            return { success: true };
          }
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
    [isConfigured]
  );

  const loginAsDemo = useCallback(async () => {
    // No longer used
  }, []);

  const signOut = useCallback(async () => {
    setIsLoading(true);
    try {
      if (isConfigured && supabase) {
        await supabase.auth.signOut();
      }
    } catch (err) {
      console.error('Erro ao encerrar sessão no Supabase:', err);
    } finally {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      localStorage.removeItem('rn_precificacao_auth_session_v1');
      localStorage.removeItem('rn_precificacao_demo_session');
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('sb-') || k.includes('supabase.auth')) {
            localStorage.removeItem(k);
          }
        });
      } catch {}
      setUser(null);
      setSessionToken(null);
      setIsLoading(false);
    }
  }, [isConfigured]);

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ success: boolean; error?: string; message?: string }> => {
      try {
        if (isConfigured && supabase) {
          const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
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
        }

        // Demo recovery simulation
        await new Promise((resolve) => setTimeout(resolve, 800));
        return {
          success: true,
          message: `Link de redefinição enviado com sucesso para ${email} (modo de teste).`,
        };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'Erro ao solicitar redefinição de senha.',
        };
      }
    },
    [isConfigured]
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
