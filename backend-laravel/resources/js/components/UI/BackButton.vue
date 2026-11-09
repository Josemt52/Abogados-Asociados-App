<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeft } from '@lucide/vue';
import { useRoute, useRouter } from 'vue-router';
import { backDestination } from '@/utils/backNavigation';

const props = defineProps<{ fallback?: string }>();
const route = useRoute();
const router = useRouter();
const destination = computed(() => {
  void route.fullPath;
  return backDestination(route.path, router.options.history.state.back, props.fallback);
});
const goBack = () => {
  if (!destination.value) return;
  if (router.options.history.state.back === destination.value) router.back();
  else void router.replace(destination.value);
};
</script>

<template>
  <button type="button" class="plain-button gap-2" :disabled="!destination" @click="goBack">
    <ArrowLeft class="h-6 w-6" aria-hidden="true" />
    Volver atrás
  </button>
</template>
