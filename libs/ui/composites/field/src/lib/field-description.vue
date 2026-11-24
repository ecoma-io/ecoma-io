<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { useFieldContext } from './field-context';
import { fieldDescriptionVariants } from './field.variants';

// FieldDescription: văn bản bổ sung muted, đăng ký id dẫn xuất từ id field
// vào context để root đưa vào aria-describedby. Unregister khi unmount để
// không để IDREF treo.
defineOptions({ name: 'EcomaFieldDescription', inheritAttrs: false });

const { id, register, unregister } = useFieldContext('FieldDescription');

const descriptionId = `${id}-description`;
register('description', descriptionId);
onBeforeUnmount(() => {
  unregister('description', descriptionId);
});
</script>

<template>
  <!-- attr fallthrough (class, data-*) trúng phần tử p gốc -->
  <p :id="descriptionId" :class="fieldDescriptionVariants()">
    <slot />
  </p>
</template>
