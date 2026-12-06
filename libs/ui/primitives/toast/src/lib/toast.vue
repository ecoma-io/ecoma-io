<script setup lang="ts">
import { CircleX, Check, X } from '@lucide/vue';
import { ToastClose, ToastDescription, ToastRoot, ToastTitle } from 'reka-ui';
import { computed } from 'vue';

import {
  toastCloseVariants,
  toastDescriptionVariants,
  toastRootVariants,
  toastTitleVariants,
  type ToastItemProps,
} from './toast.variants';

// Attrs của consumer fallthrough vào ToastRoot (li), phần tử gốc của item.
defineOptions({ name: 'EcomaToast', inheritAttrs: false });

// reka-ui quản lý timer/presence/swipe theo toast object; data-state
// open/closed điều khiển cặp animation enter/exit. Announce cho screen
// reader do ToastAnnounce của reka lo (sr-only, render trễ 2 frame theo
// khuyến nghị NVDA).
const { toast } = defineProps<ToastItemProps>();

// Icon trạng thái (aria-hidden, status đã có trong text context; icon chỉ
// tăng nhận diện thị giác, màu không phải kênh duy nhất).
const statusIcon = computed(() => {
  if (toast.status === 'success') {
    return Check;
  }
  if (toast.status === 'error') {
    return CircleX;
  }
  return null;
});
</script>

<template>
  <ToastRoot v-bind="$attrs" :toast="toast" :class="toastRootVariants()">
    <component
      :is="statusIcon"
      v-if="statusIcon"
      class="mt-0.5 size-4 shrink-0"
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <ToastTitle :class="toastTitleVariants()">
        {{ toast.title }}
      </ToastTitle>
      <ToastDescription
        v-if="toast.description"
        :class="toastDescriptionVariants()"
      >
        {{ toast.description }}
      </ToastDescription>
    </div>
    <ToastClose :class="toastCloseVariants()">
      <X class="size-4" aria-hidden="true" />
      <span class="sr-only">Close</span>
    </ToastClose>
  </ToastRoot>
</template>
