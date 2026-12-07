<script setup lang="ts">
import { computed } from 'vue';

const { locale, localeProperties } = useI18n();

useHead({
  htmlAttrs: {
    lang: locale,
    dir: computed(() => localeProperties.value.dir ?? 'ltr'),
  },
});
</script>

<template>
  <NuxtPage />
</template>
