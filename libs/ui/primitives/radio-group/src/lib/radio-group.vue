<script setup lang="ts">
import { RadioGroupRoot } from 'reka-ui';
import { type RadioGroupProps } from './radio-group.variants';

// Root của nhóm radio: reka-ui cấp role="radiogroup", điều hướng mũi tên
// (roving focus) và hidden input khi `name` được cung cấp. Đây LÀ control
// container ngữ nghĩa (không phải div style thừa); attrs ngoài (aria-label,
// aria-labelledby của consumer) fallthrough trực tiếp.
//
// Các item đặt qua RadioGroupItem (export cùng lib), API ghép theo pattern
// shadcn: nhóm và item là hai component của cùng primitive.
defineOptions({ name: 'EcomaRadioGroup' });
const { disabled = false, name, required } = defineProps<RadioGroupProps>();

const model = defineModel<string>();
</script>

<template>
  <RadioGroupRoot
    v-model="model"
    :disabled="disabled"
    :name="name"
    :required="required"
  >
    <slot />
  </RadioGroupRoot>
</template>
