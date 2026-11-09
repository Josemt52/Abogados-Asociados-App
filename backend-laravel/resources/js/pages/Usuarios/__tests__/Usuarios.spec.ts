import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import Usuarios from '@/pages/Usuarios/Usuarios.vue';
import RegistrarUsuario from '@/pages/RegistrarUsuario/RegistrarUsuario.vue';

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(), getRoles: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
  success: vi.fn(), error: vi.fn(), updateAuthenticatedUser: vi.fn(),
}));
vi.mock('@/api', () => ({ usuariosAPI: mocks }));
vi.mock('@/composables/useToast', () => ({ useToast: () => mocks }));
vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ user: ref({ id: 1, username: 'admin', rol: { id: 8, nombre: 'ADMIN' } }) }),
  updateAuthenticatedUser: mocks.updateAuthenticatedUser,
}));

const roles = [{ id: 8, nombre: 'ADMIN' }, { id: 15, nombre: 'USUARIO' }];
const operator = { id: 2, nombre: 'Operador', username: 'operador', rol: roles[1] };
const makeRouter = () => createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/paneladmin/usuarios', name: 'admin-usuarios', component: Usuarios },
    { path: '/paneladmin/usuarios/nuevo', name: 'admin-usuario-new', component: RegistrarUsuario },
  ],
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAll.mockResolvedValue([operator]);
  mocks.getRoles.mockResolvedValue(roles);
  mocks.create.mockResolvedValue(operator);
  mocks.update.mockResolvedValue(operator);
  mocks.delete.mockResolvedValue(undefined);
});

describe('Gestión de usuarios desde administración', () => {
  it('abre el formulario de registro dentro del panel', async () => {
    const router = makeRouter();
    await router.push({ name: 'admin-usuarios' });
    const wrapper = mount(Usuarios, { global: { plugins: [router] } });
    await flushPromises();
    await wrapper.findAll('button').find((button) => button.text().includes('Nuevo Usuario'))!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('admin-usuario-new');
    wrapper.unmount();
  });

  it('crea usando el ID real del rol y vuelve a la gestión de usuarios', async () => {
    const router = makeRouter();
    await router.push({ name: 'admin-usuario-new' });
    const wrapper = mount(RegistrarUsuario, { global: { plugins: [router] } });
    await flushPromises();
    await wrapper.get('#nombre').setValue('Operador nuevo');
    await wrapper.get('#username').setValue('nuevo');
    await wrapper.get('#password').setValue('secret123');
    await wrapper.get('#confirmarPassword').setValue('secret123');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledWith({
      nombre: 'Operador nuevo', username: 'nuevo', password: 'secret123', rol_id: 15,
    });
    expect(router.currentRoute.value.name).toBe('admin-usuarios');
    wrapper.unmount();
  });

  it('cancelar el registro regresa al listado administrativo', async () => {
    const router = makeRouter();
    await router.push({ name: 'admin-usuario-new' });
    const wrapper = mount(RegistrarUsuario, { global: { plugins: [router] } });
    await flushPromises();
    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('admin-usuarios');
    wrapper.unmount();
  });

  it('edita el rol disponible y conserva la contraseña cuando el campo está vacío', async () => {
    const router = makeRouter();
    await router.push({ name: 'admin-usuarios' });
    const wrapper = mount(Usuarios, { global: { plugins: [router], stubs: { Teleport: true } } });
    await flushPromises();
    await wrapper.get('button[title="Editar usuario"]').trigger('click');
    await wrapper.get('select').setValue('8');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith(2, {
      nombre: 'Operador', username: 'operador', rol_id: 8,
    });
    expect(wrapper.find('form').exists()).toBe(false);
    wrapper.unmount();
  });

  it('solo elimina después de confirmar', async () => {
    const router = makeRouter();
    await router.push({ name: 'admin-usuarios' });
    const wrapper = mount(Usuarios, { global: { plugins: [router], stubs: { Teleport: true } } });
    await flushPromises();
    await wrapper.get('button[title="Eliminar usuario"]').trigger('click');
    expect(mocks.delete).not.toHaveBeenCalled();
    await wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!.trigger('click');
    expect(mocks.delete).not.toHaveBeenCalled();
    await wrapper.get('button[title="Eliminar usuario"]').trigger('click');
    await wrapper.get('[role="dialog"]').findAll('button').find((button) => button.text() === 'Eliminar')!.trigger('click');
    await flushPromises();
    expect(mocks.delete).toHaveBeenCalledWith(2);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    wrapper.unmount();
  });
});
