<script setup lang="ts">
import { badgeVariants, type BadgeProps } from './badge.variants';

// Badge là nhãn trạng thái phi tương tác: KHÔNG role, KHÔNG tabindex, không
// phát sự kiện, chỉ hiển thị. Attrs ngoài (id, data-*, class) tự fallthrough
// vào phần tử <span> gốc; consumer muốn badge bấm được thì bọc button/link
// bên ngoài (composition), không phải nâng Badge thành control.
defineOptions({ name: 'EcomaBadge' });
const { variant = 'default' } = defineProps<BadgeProps>();
</script>

<template>
  <span :class="badgeVariants({ variant })">
    <slot />
  </span>
</template>
