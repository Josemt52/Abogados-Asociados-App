import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('@/api/auth', () => ({ authAPI: { me: mocks.me } }));

const user = { id: 1, nombre: 'Administrador', username: 'admin', rol: { id: 1, nombre: 'ADMIN' } };
const jwt = (seconds = 3600, subject = 1) => `header.${btoa(JSON.stringify({ exp: Date.now() / 1000 + seconds, sub: subject }))}.signature`;
let auth: typeof import('@/composables/useAuth');
let listenerSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  localStorage.clear();
  mocks.me.mockReset();
  listenerSpy = vi.spyOn(window, 'addEventListener');
  auth = await import('@/composables/useAuth');
});

afterEach(() => {
  auth.logout();
  for (const [event, listener] of listenerSpy.mock.calls) {
    window.removeEventListener(String(event), listener as EventListener);
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Sesión JWT', () => {
  it('descarta una sesión vencida al restaurarla', () => {
    localStorage.setItem('auth_token', jwt(-1));
    localStorage.setItem('user', JSON.stringify(user));
    expect(auth.useAuth().isAuthenticated.value).toBe(false);
    expect(localStorage.getItem('auth_token')).toBeNull();
  });

  it('comprueba el rol actual en el servidor y sustituye el rol guardado', async () => {
    localStorage.setItem('auth_token', jwt());
    localStorage.setItem('user', JSON.stringify(user));
    mocks.me.mockResolvedValue({ ...user, rol: { id: 2, nombre: 'USUARIO' } });
    expect(await auth.validateSession()).toBe(true);
    expect(auth.useAuth().isAdmin.value).toBe(false);
    expect(JSON.parse(localStorage.getItem('user')!).rol.nombre).toBe('USUARIO');
  });

  it('cierra la sesión al vencer aunque no haya peticiones API', () => {
    const state = auth.useAuth();
    state.login(user, jwt(5));
    vi.advanceTimersByTime(5000);
    expect(state.isAuthenticated.value).toBe(false);
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('comparte la validación entre navegaciones simultáneas', async () => {
    const accessToken = jwt();
    auth.useAuth().login(user, accessToken);
    mocks.me.mockResolvedValue(user);
    expect(await Promise.all([auth.validateSession(), auth.validateSession()])).toEqual([true, true]);
    expect(mocks.me).toHaveBeenCalledOnce();
    expect(mocks.me).toHaveBeenCalledWith(accessToken);
  });

  it('no restaura una sesión anterior cuando su validación llega tarde', async () => {
    let resolve!: (value: typeof user) => void;
    mocks.me.mockImplementation(() => new Promise(done => { resolve = done; }));
    const state = auth.useAuth();
    state.login(user, jwt());
    const pending = auth.validateSession();
    await vi.waitFor(() => expect(mocks.me).toHaveBeenCalledOnce());
    const nextUser = { ...user, id: 2, username: 'otro' };
    const nextToken = jwt(3600, 2);
    state.login(nextUser, nextToken);
    resolve(user);
    expect(await pending).toBe(false);
    expect(state.user.value?.username).toBe('otro');
    expect(state.token.value).toBe(nextToken);
  });

  it('refleja el cierre de sesión de otra pestaña', () => {
    const state = auth.useAuth();
    state.login(user, jwt());
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: 'auth_token', newValue: null }));
    expect(state.isAuthenticated.value).toBe(false);
  });

  it('conserva las credenciales si la comprobación falla por conexión', async () => {
    const accessToken = jwt();
    auth.useAuth().login(user, accessToken);
    mocks.me.mockRejectedValue(new Error('sin conexión'));
    expect(await auth.validateSession()).toBe(false);
    expect(localStorage.getItem('auth_token')).toBe(accessToken);
  });
});
