import { createClient, SupabaseClient } from '@supabase/supabase-js';

const env = import.meta.env as Record<string, string | undefined>;

// Retrieve credentials from common environment variable naming conventions
let supabaseUrl = (
  env.VITE_SUPABASE_URL ||
  env.NEXT_PUBLIC_SUPABASE_URL ||
  env.SUPABASE_URL ||
  ''
).trim();

let supabaseAnonKey = (
  env.VITE_SUPABASE_ANON_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  env.SUPABASE_ANON_KEY ||
  ''
).trim();

export const DEFAULT_PARAMS_PROFILE_ID = '__app_default_params__';
export const RMR_DATA_PROFILE_ID = '__app_rmr_data__';

const LEGACY_LOCAL_KEYS = [
  'rn_precificacao_auth_session_v1',
  'rn_precificacao_demo_session',
  'rn_precificacao_profiles_prod_v1',
  'rn_precificacao_profiles_subtabs_v5',
  'rn_precificacao_users_prod_v1',
  'rn_precificacao_users_subtabs_v5',
  'rn_precificacao_orcamentos_prod_v1',
  'rn_precificacao_orcamentos_data_v2',
  'rn_precificacao_deleted_orcamentos_v1',
  'rn_precificacao_default_params_v1',
  'rn_precificacao_produtos_prod_v1',
  'rn_precificacao_deleted_produtos_v1',
  'rn_precificacao_movimentacoes_prod_v1',
  'rn_precificacao_deleted_movimentacoes_v1',
];

export const clearLegacyLocalStorageData = () => {
  if (typeof window === 'undefined') return;
  try {
    LEGACY_LOCAL_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith('sb-') || k.includes('supabase.auth')) {
        localStorage.removeItem(k);
      }
    });
  } catch {
    // ignore storage access issues
  }
};

// Check if credentials are valid and not placeholders
export const isSupabaseConfigured = (): boolean => {
  if (!supabaseUrl || !supabaseAnonKey) return false;
  if (
    supabaseUrl.includes('your-project-id') ||
    supabaseAnonKey.includes('...')
  ) {
    return false;
  }
  try {
    const url = new URL(supabaseUrl);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
};

const getCleanSupabaseUrl = (raw: string) => {
  return raw.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '').trim();
};

const createConfiguredClient = (url: string, key: string): SupabaseClient => {
  return createClient(getCleanSupabaseUrl(url), key, {
    auth: {
      storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
};

// Initialize the client conditionally to prevent runtime exceptions when env vars are pending
export let supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createConfiguredClient(supabaseUrl, supabaseAnonKey)
  : null;

let pendingConfigPromise: Promise<SupabaseClient | null> | null = null;

export const getSupabaseClient = async (): Promise<SupabaseClient | null> => {
  if (supabase) return supabase;

  if (pendingConfigPromise) {
    return pendingConfigPromise;
  }

  pendingConfigPromise = (async () => {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.supabaseUrl && data?.supabaseAnonKey) {
          supabaseUrl = String(data.supabaseUrl).trim();
          supabaseAnonKey = String(data.supabaseAnonKey).trim();
          if (isSupabaseConfigured()) {
            supabase = createConfiguredClient(supabaseUrl, supabaseAnonKey);
            return supabase;
          }
        }
      }
    } catch {
      // ignore runtime config fetch errors
    } finally {
      pendingConfigPromise = null;
    }
    return supabase;
  })();

  return pendingConfigPromise;
};

export const getSupabaseConfigStatus = () => {
  return {
    isConfigured: isSupabaseConfigured(),
    urlConfigured: Boolean(supabaseUrl && !supabaseUrl.includes('your-project-id')),
    keyConfigured: Boolean(supabaseAnonKey && !supabaseAnonKey.includes('...')),
    rawUrl: supabaseUrl || '',
  };
};
