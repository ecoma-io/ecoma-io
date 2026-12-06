<script setup lang="ts">
import { useFieldContext } from './field-context';
import { labelVariants } from '@workspace/ui-label';
import type { LabelSize } from '@workspace/ui-label';

// FieldLabel: bọc Label primitive (composition, không nhân bản style) và
// tự gắn for=context.id; association label/control deterministic không cần
// consumer cung cấp id. Nhãn text là slot của consumer.
defineOptions({ name: 'EcomaFieldLabel', inheritAttrs: false });

const { size = 'default' } = defineProps<{ size?: LabelSize }>();

const { id } = useFieldContext('FieldLabel');
</script>

<template>
  <!-- attr fallthrough (class, data-*) trúng phần tử label gốc -->
  <label :for="id" :class="labelVariants({ size })">
    <slot />
  </label>
</template>
