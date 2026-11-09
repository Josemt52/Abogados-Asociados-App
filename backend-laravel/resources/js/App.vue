<script setup lang="ts">
import { watch } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import ToastContainer from '@/components/ToastContainer.vue';
import { useAuth } from '@/composables/useAuth';

const route = useRoute();
const router = useRouter();
const { isLoading, isAuthenticated, isAdmin } = useAuth();

watch(isAuthenticated, (authenticated) => {
  if (!authenticated && route.matched.some(record => record.meta.requiresAuth)) {
    void router.replace({ name: 'login', query: { redirect: route.fullPath } });
  }
});

watch(isAdmin, (admin) => {
  if (!admin && isAuthenticated.value && route.matched.some(record => record.meta.requiresAdmin)) {
    void router.replace({ name: 'main' });
  }
});
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <div
      v-if="isLoading"
      class="flex min-h-screen items-center justify-center"
      role="status"
      aria-live="polite"
    >
      <span class="animate-pulse text-gray-500">Cargando aplicación...</span>
    </div>

    <RouterView v-else />
    <ToastContainer />
  </div>
</template>

