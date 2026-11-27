import axios from 'axios';
import { toast } from '@/composables/useToast';
import { useAuth } from '@/composables/useAuth';

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '');

const axiosInstance = axios.create({
    baseURL: configuredApiUrl ? `${configuredApiUrl}/api` : '/api',
    headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
    },
});

axiosInstance.interceptors.request.use((config) => {
    const token = useAuth().token.value;

    if (token) {
        config.headers.set('Authorization', `Bearer ${token}`, false);
    }

    return config;
});

axiosInstance.interceptors.response.use(
    (response) => response,
    (error) => {
        if (axios.isCancel(error)) return Promise.reject(error);
        const status = error.response?.status;
        const data = error.response?.data;
        const isLoginRequest = error.config?.url?.includes('/auth/login');

        if (status === 401 && !isLoginRequest) {
            const { token, logout } = useAuth();
            // Una respuesta de una sesión anterior no debe cerrar una sesión
            // que se haya iniciado mientras esa petición estaba en curso.
            if (token.value && error.config?.headers?.Authorization === `Bearer ${token.value}`) {
                logout();
                toast.error('Sesión expirada. Inicia sesión nuevamente.');
            }
        } else if (status === 403) {
            toast.error(data?.error || 'No tienes permisos para realizar esta acción.');
        } else if (status === 404) {
            toast.error(data?.message || data?.error || 'Recurso no encontrado.');
        } else if (status === 409) {
            toast.error(data?.message || data?.error || 'El recurso cambió. Actualiza la vista e inténtalo nuevamente.');
        } else if (status === 422 && data?.errors) {
            const firstError = Object.values(data.errors)[0];
            toast.error(Array.isArray(firstError) ? String(firstError[0]) : 'Error de validación.');
        } else if (status >= 500) {
            toast.error('Error del servidor. Intenta nuevamente más tarde.');
        } else if (!error.response && error.request) {
            toast.error('No se pudo conectar con el servidor.');
        }

        return Promise.reject(error);
    },
);

export default axiosInstance;
