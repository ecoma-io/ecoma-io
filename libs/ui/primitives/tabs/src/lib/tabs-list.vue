<script setup lang="ts">
import { TabsList } from 'reka-ui';
import { tabsListVariants } from './tabs.variants';

// Tab list (track): reka-ui cấp role="tablist" và điều phối roving focus;
// component này chỉ bọc style token. Attrs ngoài fallthrough trực tiếp.
defineOptions({ name: 'EcomaTabsList' });
</script>

<template>
  <TabsList :class="tabsListVariants()">
    <slot />
  </TabsList>
</template>
