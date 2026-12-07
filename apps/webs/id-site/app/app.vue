<script setup lang="ts">
import { computed } from 'vue';

const { t, locale, localeProperties } = useI18n();

useHead({
  htmlAttrs: {
    lang: locale,
    dir: computed(() => localeProperties.value.dir ?? 'ltr'),
  },
});
</script>

<template>
  <main>
    <h1>{{ t('title') }}</h1>
    <p>{{ t('description') }}</p>
  </main>
</template>
