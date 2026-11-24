<script setup lang="ts">
import { labelVariants, type LabelProps } from './label.variants';

// Native <label> thuần: attrs ngoài (for, id, aria-*, event listener) tự
// fallthrough vào phần tử <label> gốc, association với control là việc của
// composition (for/id của consumer trúng control qua attr thật).
defineOptions({ name: 'EcomaLabel' });
const { size = 'default' } = defineProps<LabelProps>();
</script>

<template>
  <label :class="labelVariants({ size })">
    <slot />
  </label>
</template>
