import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import axios from '@/api/axios';

const mocks = vi.hoisted(() => ({ token: { value: 'actual' as string | null }, logout: vi.fn(), error: vi.fn() }));
vi.mock('@/composables/useAuth', () => ({ useAuth: () => ({ token: mocks.token, logout: mocks.logout }) }));
vi.mock('@/composables/useToast', () => ({ toast: { error: mocks.error } }));

beforeEach(() => {
  mocks.token.value = 'actual';
  mocks.logout.mockReset().mockImplementation(() => { mocks.token.value = null; });
  mocks.error.mockReset();
});

describe('Respuestas de autenticación', () => {
  it('una respuesta 401 antigua no cierra una sesión nueva', async () => {
    await expect(axios.get('/expedientes', { adapter: async config => {
      config.headers = new AxiosHeaders({ Authorization: 'Bearer anterior' });
      throw new AxiosError('Unauthorized', '401', config, {}, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
    } })).rejects.toThrow();
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('cierra la sesión actual una sola vez ante varios 401', async () => {
    const adapter = async (config: Parameters<NonNullable<import('axios').AxiosAdapter>>[0]) => {
      throw new AxiosError('Unauthorized', '401', config, {}, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
    };
    await Promise.allSettled([axios.get('/expedientes', { adapter }), axios.get('/estadisticas', { adapter })]);
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(mocks.error).toHaveBeenCalledOnce();
  });

  it('un login incorrecto no produce el aviso de sesión expirada', async () => {
    await expect(axios.post('/auth/login', {}, { adapter: async config => {
      throw new AxiosError('Unauthorized', '401', config, {}, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
    } })).rejects.toThrow();
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });
});
