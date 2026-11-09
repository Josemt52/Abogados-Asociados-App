<script setup lang="ts">
import { useRouter } from 'vue-router';
import type { Expediente } from '@/api';
import ExpedienteForm from '@/components/ExpedienteForm/ExpedienteForm.vue';
import { backDestination } from '@/utils/backNavigation';

const router = useRouter();
const cancel = () => router.replace(backDestination('/expedientes/nuevo', router.options.history.state.back) || '/main');
const created = (expediente: Expediente) => router.replace({
  name: 'expediente-detail', params: { id: expediente.id },
});
</script>

<template>
  <section class="simple-page">
    <h1>Nuevo expediente</h1>
    <ExpedienteForm @success="created" @cancel="cancel" />
  </section>
</template>
