<script setup lang="ts">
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
