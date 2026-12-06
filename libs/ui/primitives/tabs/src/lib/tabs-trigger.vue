<script setup lang="ts">
import { TabsTrigger } from 'reka-ui';
import { tabsTriggerVariants } from './tabs.variants';

// Tab trigger: reka-ui cấp role="tab", aria-selected, data-state
// (active/inactive), roving tabindex và điều hướng mũi tên do root điều phối.
// Attrs ngoài (id, aria-*) fallthrough vào phần tử button gốc để label[for]
// của consumer trúng đúng trigger.
defineOptions({ name: 'EcomaTabsTrigger' });

interface TabsTriggerProps {
  /** Giá trị khớp với tab panel tương ứng (TabsContent cùng value). */
  value: string;
  disabled?: boolean;
}

defineProps<TabsTriggerProps>();
</script>

<template>
  <TabsTrigger
    :value="value"
    :disabled="disabled"
    :class="tabsTriggerVariants()"
  >
    <slot />
  </TabsTrigger>
</template>
