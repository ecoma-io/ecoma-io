<script setup lang="ts">
import { inputVariants, type InputProps } from './input.variants';

// Attrs ngoài (id, name, type, placeholder, aria-*, event listener) tự
// fallthrough vào phần tử <input> gốc, single-root component nên Vue merge
// class tự động và label/for của consumer trúng đúng control. Không bọc div
// ngoài: input là phần tử điều khiển duy nhất của component.
const { size = 'default' } = defineProps<InputProps>();

const model = defineModel<string>();

defineOptions({ name: 'EcomaInput' });

// Consumer pass `aria-invalid` attr trực tiếp sẽ GHI ĐÈ binding từ prop
// (mergeProps của Vue: attr ngoài thắng, last-wins). Chủ đích: consumer
// quyết định cuối; class `aria-invalid:*` vẫn khớp vì variants key trên
// attribute DOM cuối cùng.
</script>

<template>
  <input
    v-model="model"
    :class="inputVariants({ size })"
    :aria-invalid="invalid || undefined"
  />
</template>
