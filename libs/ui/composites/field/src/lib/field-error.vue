<script setup lang="ts">
import { computed, onBeforeUnmount, watchEffect } from 'vue';
import { useFieldContext } from './field-context';
import { fieldErrorVariants } from './field.variants';

// FieldError: message lỗi của field. KHÔNG render gì khi không có lỗi
// (empty render theo contract); khi có lỗi render role="alert" để
// screen reader đọc ngay và đăng ký id vào aria-describedby của field.
defineOptions({ name: 'EcomaFieldError', inheritAttrs: false });

const props = defineProps<{ error?: string | false | null | undefined }>();

const { id, register, unregister } = useFieldContext('FieldError');

const errorId = `${id}-error`;
const hasError = computed(
  () => typeof props.error === 'string' && props.error.length > 0,
);

// Đăng ký id THEO TRẠNG THÁI: chỉ khi lỗi đang hiển thị, vì nếu không
// aria-describedby của root sẽ chứa IDREF treo khi lỗi ẩn (axe bắt).
watchEffect(() => {
  if (hasError.value) {
    register('error', errorId);
  } else {
    unregister('error', errorId);
  }
});
onBeforeUnmount(() => {
  unregister('error', errorId);
});
</script>

<template>
  <!-- Không có lỗi: render KHÔNG GÌ (comment node), để id không được đăng
       ký nên describedBy của root không bao giờ trỏ tới node này. -->
  <p v-if="hasError" :id="errorId" role="alert" :class="fieldErrorVariants()">
    <!-- attr fallthrough (class, data-*) trúng phần tử p gốc -->
    {{ error }}
  </p>
</template>
