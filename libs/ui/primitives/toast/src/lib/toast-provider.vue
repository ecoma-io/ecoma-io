<script setup lang="ts">
import { ToastProvider as RekaToastProvider, ToastViewport } from 'reka-ui';

import {
  toastViewportVariants,
  type ToastProviderProps,
} from './toast.variants';
import ToastList from './toast-list.vue';

// Attrs của consumer trúng viewport (target hotkey F8 + focus region).
defineOptions({ name: 'EcomaToastProvider', inheritAttrs: false });

// Provider giữ store toast; viewport render stack góc dưới-phải. Toast
// thêm qua useToast() ở bất kỳ component con nào của provider.
const { duration = 5000 } = defineProps<ToastProviderProps>();
</script>

<template>
  <RekaToastProvider :duration="duration">
    <!-- UI của consumer phải render trong slot (con của provider mới gọi -->
    <!-- được useToast()); viewport xếp dưới cùng, stack toast tự quản. -->
    <slot />
    <!-- ToastList đặt NGOÀI viewport: reka render sr-only announce span -->
    <!-- như con trực tiếp của ToastRoot (teleport riêng li vào ol), giữ -->
    <!-- span ngoài ol để list không chứa non-li (axe rule "list"). -->
    <div class="contents">
      <ToastList />
    </div>
    <ToastViewport v-bind="$attrs" :class="toastViewportVariants()" />
  </RekaToastProvider>
</template>
