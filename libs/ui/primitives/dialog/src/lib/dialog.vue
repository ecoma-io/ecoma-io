<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui';
import {
  dialogContentVariants,
  dialogDescriptionVariants,
  dialogOverlayVariants,
  dialogTitleVariants,
} from './dialog.variants';
import type { DialogProps } from './dialog.variants';

// reka-ui cấp focus trap, Esc + overlay click close, aria-labelledby từ
// DialogTitle và aria-describedby từ DialogDescription. Component bọc
// composition mặc định: slot trigger (asChild), tiêu đề/mô tả qua prop,
// nội dung qua slot mặc định, footer qua slot.
//
// Attrs của consumer (id, data-*, class) trúng DialogContent, phần tử
// container của hộp thoại.
defineOptions({ name: 'EcomaDialog', inheritAttrs: false });

const { title, description = undefined } = defineProps<DialogProps>();

// Controlled qua v-model (open); không bắt buộc, reka quản lý open nội bộ
// khi không controlled.
const open = defineModel<boolean>('open');

// Attrs đẩy lên DialogContent; khi không có description thì kèm
// aria-describedby: null để xoá attr treo mà reka tự gắn (mergeProps của
// Vue cho nguồn sau thắng, kể cả undefined/null → patch xoá attr).
const attrs = useAttrs();
const contentAttrs = computed(() =>
  description ? attrs : { ...attrs, 'aria-describedby': null },
);
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay :class="dialogOverlayVariants()" />
      <!-- reka luôn gắn aria-describedby trỏ id mô tả (kể cả khi không có
           DialogDescription → id treo, axe fail IDREF). Ghi đè null để xoá
           attr khi không có mô tả; có mô tả thì để reka tự giữ. -->
      <DialogContent v-bind="contentAttrs" :class="dialogContentVariants()">
        <DialogTitle :class="dialogTitleVariants()">{{ title }}</DialogTitle>
        <DialogDescription
          v-if="description"
          :class="dialogDescriptionVariants()"
        >
          {{ description }}
        </DialogDescription>
        <slot />
        <slot name="footer" />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
