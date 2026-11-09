import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { useAuth, validateSession } from '@/composables/useAuth';

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean;
    requiresAdmin?: boolean;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/pages/Login/Login.vue'),
  },
  {
    path: '/expedientes/:expedienteId/resoluciones/:resolucionId/editar',
    name: 'resolution-editor',
    component: () => import('@/pages/ResolutionEdit/ResolutionEdit.vue'),
    meta: { requiresAuth: true },
  },
  {
    path: '/',
    component: () => import('@/components/Layout/Layout.vue'),
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        redirect: '/main',
      },
      {
        path: 'main',
        name: 'main',
        component: () => import('@/pages/Main/Main.vue'),
      },
      {
        path: 'expedientes',
        name: 'expedientes',
        component: () => import('@/pages/Expedientes/Expedientes.vue'),
      },
      {
        path: 'expedientes/nuevo',
        name: 'expediente-new',
        component: () => import('@/pages/Expedientes/NuevoExpediente.vue'),
      },
      {
        path: 'expedientes/:id',
        name: 'expediente-detail',
        component: () => import('@/pages/ExpedienteDetail/ExpedienteDetail.vue'),
        props: true,
      },
      {
        path: 'expedientes/:id/editar',
        name: 'expediente-edit',
        component: () => import('@/pages/ExpedienteDetail/ExpedienteDetail.vue'),
        props: true,
      },
      {
        path: 'carga-masiva',
        name: 'carga-masiva',
        component: () => import('@/pages/CargaMasiva/CargaMasiva.vue'),
      },
    ],
  },
  {
    path: '/paneladmin',
    component: () => import('@/components/Layout/AdminLayout.vue'),
    meta: { requiresAuth: true, requiresAdmin: true },
    children: [
      {
        path: '',
        name: 'panel-admin',
        component: () => import('@/pages/PanelAdmin/PanelAdmin.vue'),
      },
      {
        path: 'usuarios',
        name: 'admin-usuarios',
        component: () => import('@/pages/Usuarios/Usuarios.vue'),
      },
      {
        path: 'usuarios/nuevo',
        name: 'admin-usuario-new',
        component: () => import('@/pages/RegistrarUsuario/RegistrarUsuario.vue'),
      },
    ],
  },
  {
    path: '/usuarios',
    redirect: { name: 'admin-usuarios' },
  },
  {
    path: '/usuarios/registrar',
    redirect: { name: 'admin-usuario-new' },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/main',
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  const { isAdmin, token } = useAuth();
  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth);
  const validSession = (requiresAuth || to.name === 'login') && token.value
    ? await validateSession()
    : false;

  if (to.name === 'login' && validSession) {
    return { name: 'main', replace: true };
  }

  if (requiresAuth && !validSession) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
      replace: true,
    };
  }

  if (to.matched.some((record) => record.meta.requiresAdmin) && !isAdmin.value) {
    return { name: 'main', replace: true };
  }

  return true;
});

export default router;
