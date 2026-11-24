<script setup lang="ts">
import { useToastManager } from 'reka-ui';

import Toast from './toast.vue';

// Component nội bộ của ToastProvider: phải đứng LÀ CON của reka
// ToastProvider mới inject được context, v-for không thể nằm trong
// toast-provider.vue (setup chạy trước provider).
const { toasts } = useToastManager();

// Announce dùng sẵn của reka: ToastRootImpl render sr-only role="alert"
// (assertive) chứa provider label + nội dung toast, sau 2 frame rAF hoặc
// 1s. KHÔNG tự dựng live region nữa, hai region cùng nội dung sẽ bị
// screen reader đọc kép.
</script>

<template>
  <Toast v-for="item in toasts" :key="item.id" :toast="item" />
</template>
