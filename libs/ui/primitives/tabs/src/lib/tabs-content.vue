<script setup lang="ts">
import { TabsContent } from 'reka-ui';
import { tabsContentVariants } from './tabs.variants';

// Tab panel: reka-ui cấp role="tabpanel", tabindex=0 (focusable theo APG),
// data-state active/inactive và Presence mount/unmount theo tab active.
// Attrs ngoài fallthrough trực tiếp.
defineOptions({ name: 'EcomaTabsContent' });

interface TabsContentProps {
  /** Giá trị khớp với tab trigger tương ứng (TabsTrigger cùng value). */
  value: string;
}

defineProps<TabsContentProps>();
</script>

<template>
  <TabsContent :value="value" :class="tabsContentVariants()">
    <slot />
  </TabsContent>
</template>
