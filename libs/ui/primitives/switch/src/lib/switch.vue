<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { playSound } from '@workspace/ui-foundation';
import {
  switchVariants,
  switchThumbVariants,
  type SwitchProps,
} from './switch.variants';

// reka-ui cấp role="switch", aria-checked, Space/Enter toggle và tabindex
// đúng; component này chỉ bọc style token + size. Attrs ngoài (id, aria-*,
// event listener) fallthrough qua SwitchRoot vào phần tử button gốc,
// label[for] của consumer trúng đúng control.
//
// `name` được reka-ui forward vào VisuallyHiddenInput (form participation)
// đúng contract, primitive không tự dựng hidden input.
//
// Âm thanh: click là sự kiện đúng duy nhất, root là button native nên
// Enter/Space cũng sinh click, và button disabled không sinh click. Consumer
// gắn @click riêng thì Vue merge cả hai listener (cùng chạy).
defineOptions({ name: 'EcomaSwitch' });
const {
  size = 'default',
  disabled = false,
  name,
  required,
} = defineProps<SwitchProps>();

const model = defineModel<boolean>();
</script>

<template>
  <SwitchRoot
    v-model="model"
    :class="switchVariants({ size })"
    :disabled="disabled"
    :name="name"
    :required="required"
    @click="playSound('toggle')"
  >
    <SwitchThumb :class="switchThumbVariants({ size })" />
  </SwitchRoot>
</template>
