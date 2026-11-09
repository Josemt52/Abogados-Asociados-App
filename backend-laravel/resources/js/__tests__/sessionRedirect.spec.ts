import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ref, type Ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App.vue';

const mocks = vi.hoisted(() => ({ auth: null as unknown as {
  isAuthenticated: Ref<boolean>;
  isAdmin: Ref<boolean>;
  isLoading: Ref<boolean>;
} }));
vi.mock('@/composables/useAuth', () => ({ useAuth: () => mocks.auth }));

beforeEach(() => {
  mocks.auth = { isAuthenticated: ref(true), isAdmin: ref(true), isLoading: ref(false) };
});

const setup = async (path: string) => {
  const empty = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: empty },
      { path: '/main', name: 'main', component: empty, meta: { requiresAuth: true } },
      { path: '/paneladmin', component: empty, meta: { requiresAuth: true, requiresAdmin: true } },
      { path: '/expedientes/7/resoluciones/3/editar', component: empty, meta: { requiresAuth: true } },
    ],
  });
  await router.push(path);
  const wrapper = mount(App, { global: { plugins: [router], stubs: { ToastContainer: true } } });
  return { wrapper, router };
};

describe('Redirección global de sesión', () => {
  it.each(['/paneladmin', '/expedientes/7/resoluciones/3/editar'])('una sesión cerrada sale de %s y conserva el destino', async (path) => {
    const { wrapper, router } = await setup(path);
    mocks.auth.isAuthenticated.value = false;
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query.redirect).toBe(path);
    wrapper.unmount();
  });

  it('sale del panel si el servidor informa que el usuario ya no es administrador', async () => {
    const { wrapper, router } = await setup('/paneladmin');
    mocks.auth.isAdmin.value = false;
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('main');
    wrapper.unmount();
  });
});
