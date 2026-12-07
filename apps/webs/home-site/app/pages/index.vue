<script setup lang="ts">
import { computed } from 'vue';

const { t } = useI18n();

useHead({ title: computed(() => t('title')) });
</script>

<template>
  <main>
    <h1>{{ t('title') }}</h1>
    <p>{{ t('description') }}</p>
  </main>
</template>
