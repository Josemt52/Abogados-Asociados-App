import { beforeEach, describe, expect, it, vi } from 'vitest';
import router from '@/router';

const mocks = vi.hoisted(() => ({
  token: { value: null as string | null },
  isAdmin: { value: false },
  validateSession: vi.fn(),
}));
vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ token: mocks.token, isAdmin: mocks.isAdmin }),
  validateSession: mocks.validateSession,
}));

beforeEach(async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  mocks.token.value = null;
  mocks.isAdmin.value = false;
  mocks.validateSession.mockReset().mockResolvedValue(false);
  await router.replace('/login');
  mocks.validateSession.mockClear();
});

describe('Protección de rutas administrativas', () => {
  it('envía al login y conserva el destino si no hay sesión', async () => {
    await router.push('/paneladmin/usuarios');
    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query.redirect).toBe('/paneladmin/usuarios');
    expect(mocks.validateSession).not.toHaveBeenCalled();
  });

  it('permite gestionar usuarios cuando el servidor confirma el rol ADMIN', async () => {
    mocks.token.value = 'valid-token';
    mocks.isAdmin.value = true;
    mocks.validateSession.mockResolvedValue(true);
    await router.push('/paneladmin/usuarios');
    expect(mocks.validateSession).toHaveBeenCalled();
    expect(router.currentRoute.value.name).toBe('admin-usuarios');
  });

  it('descarta un rol ADMIN guardado si el servidor confirma USUARIO', async () => {
    mocks.token.value = 'valid-token';
    mocks.isAdmin.value = true;
    mocks.validateSession.mockImplementation(async () => {
      mocks.isAdmin.value = false;
      return true;
    });
    await router.push('/paneladmin/usuarios');
    expect(router.currentRoute.value.name).toBe('main');
  });

  it('abre el menú al visitar login con una sesión válida', async () => {
    mocks.token.value = 'valid-token';
    mocks.validateSession.mockResolvedValue(true);
    await router.push('/login?redirect=/paneladmin');
    expect(router.currentRoute.value.name).toBe('main');
  });
});
