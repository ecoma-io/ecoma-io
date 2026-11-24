<script setup lang="ts">
import { TabsRoot } from 'reka-ui';

// Root của nhóm tab: reka-ui cấp role=tablist/tab/tabpanel, aria-selected,
// điều hướng mũi tên với roving tabindex giữa các trigger, và đồng bộ
// panel hiển thị theo value. Attrs ngoài (id, aria-label, class…) fallthrough
// trực tiếp vào phần tử gốc, container ngữ nghĩa, không nuốt attrs.
//
// Các phần đặt qua TabsList/TabsTrigger/TabsContent (export cùng lib), API
// ghép theo pattern shadcn: root/list/trigger/content là các component của
// cùng primitive.
defineOptions({ name: 'EcomaTabs' });

const model = defineModel<string>();
</script>

<template>
  <TabsRoot v-model="model">
    <slot />
  </TabsRoot>
</template>
