<script setup lang="ts">
import { textareaVariants, type TextareaProps } from './textarea.variants';

// Attrs ngoài (id, name, rows, placeholder, aria-*, event listener) tự
// fallthrough vào phần tử <textarea> gốc, single-root component nên Vue merge
// class tự động và label/for của consumer trúng đúng control. Không bọc div
// ngoài: textarea là phần tử điều khiển duy nhất của component.
defineOptions({ name: 'EcomaTextarea' });
const { size = 'default' } = defineProps<TextareaProps>();

const model = defineModel<string>();

// Consumer pass `aria-invalid` attr trực tiếp sẽ GHI ĐÈ binding từ prop
// (mergeProps của Vue: attr ngoài thắng, last-wins). Chủ đích: consumer
// quyết định cuối; class `aria-invalid:*` vẫn khớp vì variants key trên
// attribute DOM cuối cùng. (Pattern chung với input.vue.)
</script>

<template>
  <textarea
    v-model="model"
    :class="textareaVariants({ size })"
    :aria-invalid="invalid || undefined"
  />
</template>
