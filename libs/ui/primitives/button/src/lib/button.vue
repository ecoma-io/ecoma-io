<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import { playSound } from '@workspace/ui-foundation';
import { buttonVariants, type ButtonProps } from './button.variants';

// Attrs ngoài (class, disabled, aria-label…) vào <button> gốc qua restAttrs:
// component TẮT fallthrough tự động (inheritAttrs: false) vì onClick phải tách
// riêng để loading chặn được duy nhất handler của consumer thay vì để Vue gắn
// song song (một listener còn lại trên cùng element thì chặn bằng event API
// không tin cậy theo thứ tự đăng ký). Handler nội tại phát sound preset
// 'click' qua sound foundation (Web Audio, tự no-op khi không có AudioContext)
// rồi gọi handler consumer; khi loading, cả hai bị bỏ qua và preventDefault
// chặn click-to-submit (Enter trong form vẫn submit qua form; hạn chế đã
// biết, cần chặn thì consumer tự xử lý). Nút disabled không sinh event click
// nên không phát âm.
defineOptions({ name: 'EcomaButton', inheritAttrs: false });
const {
  variant = 'default',
  size = 'default',
  type = 'button',
  loading = false,
} = defineProps<ButtonProps>();

const attrs = useAttrs();
// attrs là reactive: strip qua computed giữ tính phản ứng cho attrs thêm sau.
const restAttrs = computed(() => {
  const { onClick: _consumerClick, ...rest } = attrs;
  return rest;
});

function handleClick(event: MouseEvent): void {
  if (loading) {
    // Busy: giữ nút enabled (focus + AT đọc aria-busy), chặn action thay vì
    // chặn event portability.
    event.preventDefault();
    return;
  }
  playSound('click');
  const consumerClick = attrs.onClick;
  if (typeof consumerClick === 'function') {
    (consumerClick as (e: MouseEvent) => void)(event);
  } else if (Array.isArray(consumerClick)) {
    for (const handler of consumerClick) {
      (handler as (e: MouseEvent) => void)(event);
    }
  }
}
</script>

<template>
  <button
    :type="type"
    :class="buttonVariants({ variant, size })"
    :aria-busy="loading || undefined"
    v-bind="restAttrs"
    @click="handleClick"
  >
    <!-- Spinner cung 90° quay bằng animate-ecoma-loader; motion-reduce: cung
         tĩnh (glyph loader quen thuộc) + aria-busy + nhãn truyền đạt trạng
         thái. Thuần trang trí nên aria-hidden. -->
    <svg
      v-if="loading"
      class="size-4 shrink-0 motion-safe:animate-ecoma-loader"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="6.5"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray="10.21 30.63"
      />
    </svg>
    <slot />
  </button>
</template>
