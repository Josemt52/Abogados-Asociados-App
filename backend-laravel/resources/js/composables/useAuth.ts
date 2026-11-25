import { computed, readonly, ref } from 'vue';

export interface UserRole {
  id: number;
  nombre: string;
}

export interface User {
  id: number | string;
  nombre: string;
  username: string;
  email?: string | null;
  rol: UserRole;
}

const AUTH_TOKEN_KEY = 'auth_token';
const USER_KEY = 'user';

const user = ref<User | null>(null);
const token = ref<string | null>(null);
const isLoading = ref(true);
let initialized = false;
let logoutListenerRegistered = false;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let validation: { token: string; promise: Promise<boolean> } | null = null;

const canUseStorage = () => typeof window !== 'undefined' && 'localStorage' in window;

const clearStoredSession = () => {
  if (!canUseStorage()) {
    return;
  }

  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch (error) {
    console.warn('[Auth] No se pudo limpiar la sesión guardada.', error);
  }
};

const resetSession = () => {
  clearTimeout(expiryTimer);
  clearStoredSession();
  user.value = null;
  token.value = null;
  isLoading.value = false;
};

const isStoredUser = (value: unknown): value is User => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<User>;
  return (typeof candidate.id === 'number' || typeof candidate.id === 'string')
    && typeof candidate.nombre === 'string'
    && typeof candidate.username === 'string' && candidate.username.trim().length > 0
    && typeof candidate.rol?.nombre === 'string';
};

const expirationTime = (accessToken: string): number | null => {
  try {
    const payload = accessToken.split('.')[1];
    if (!payload) return null;
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
};

const scheduleExpiration = () => {
  clearTimeout(expiryTimer);
  if (!token.value) return;
  const expiration = expirationTime(token.value);
  if (expiration === null || expiration <= Date.now()) {
    resetSession();
    return;
  }
  expiryTimer = setTimeout(scheduleExpiration, Math.min(expiration - Date.now(), 2_147_483_647));
};

const registerLogoutListener = () => {
  if (typeof window === 'undefined' || logoutListenerRegistered) {
    return;
  }

  window.addEventListener('app:logout', resetSession);
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== AUTH_TOKEN_KEY && event.key !== USER_KEY) return;
    restoreStoredSession();
    if (token.value) void validateSession();
  });
  logoutListenerRegistered = true;
};

const restoreStoredSession = () => {
  if (!canUseStorage()) {
    isLoading.value = false;
    return;
  }

  try {
    const storedToken = window.localStorage.getItem(AUTH_TOKEN_KEY);
    const storedUser = window.localStorage.getItem(USER_KEY);

    if (!storedToken || !storedUser) {
      resetSession();
      return;
    }

    const parsedUser: unknown = JSON.parse(storedUser);
    if (!isStoredUser(parsedUser)) {
      resetSession();
      return;
    }

    token.value = storedToken;
    user.value = parsedUser;
    scheduleExpiration();
  } catch (error) {
    console.warn('[Auth] La sesión guardada no es válida.', error);
    resetSession();
    return;
  }

  isLoading.value = false;
};

export const initializeAuth = () => {
  if (initialized) return;
  initialized = true;
  registerLogoutListener();
  restoreStoredSession();
};

export const login = (authenticatedUser: User, accessToken?: string | null) => {
  if (!accessToken) {
    console.warn('[Auth] Se intentó iniciar sesión sin un token JWT.');
    resetSession();
    return;
  }

  try {
    if (canUseStorage()) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, accessToken);
      window.localStorage.setItem(USER_KEY, JSON.stringify(authenticatedUser));
    }
  } catch (error) {
    console.warn('[Auth] No se pudo guardar la sesión.', error);
  }

  user.value = authenticatedUser;
  token.value = accessToken;
  scheduleExpiration();
  isLoading.value = false;
};

// Revalida el token y el rol con Laravel antes de entrar en rutas protegidas.
// El usuario guardado en el navegador solo permite restaurar la sesión visual.
export const validateSession = (): Promise<boolean> => {
  initializeAuth();
  scheduleExpiration();
  const accessToken = token.value;
  if (!accessToken) return Promise.resolve(false);
  if (validation?.token === accessToken) return validation.promise;

  const promise = (async () => {
    try {
      const { authAPI } = await import('@/api/auth');
      const authenticatedUser = await authAPI.me(accessToken);
      if (token.value !== accessToken) return false;
      login(authenticatedUser, accessToken);
      return Boolean(token.value);
    } catch {
      // Un fallo de red no destruye las credenciales guardadas. El guard
      // impide abrir la ruta hasta que el servidor valide la sesión.
      return false;
    } finally {
      if (validation?.token === accessToken) validation = null;
    }
  })();
  validation = { token: accessToken, promise };
  return promise;
};

export const updateAuthenticatedUser = (updatedUser: User) => {
  if (String(updatedUser.id) === String(user.value?.id) && token.value) login(updatedUser, token.value);
};

export const logout = () => {
  resetSession();
};

const isAuthenticated = computed(() => Boolean(user.value && token.value));
const isAdmin = computed(() => user.value?.rol?.nombre?.toUpperCase() === 'ADMIN');

export const useAuth = () => {
  initializeAuth();

  return {
    user: readonly(user),
    token: readonly(token),
    isAuthenticated: readonly(isAuthenticated),
    isLoading: readonly(isLoading),
    isAdmin: readonly(isAdmin),
    login,
    logout,
    updateAuthenticatedUser,
  };
};

