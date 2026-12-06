<script setup lang="ts">
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui';
import { computed, useAttrs } from 'vue';
import { tooltipContentVariants, type TooltipProps } from './tooltip.variants';

// reka-ui cấp mở bằng hover lẫn focus, Esc/blur dismiss, aria-describedby
// trên trigger trỏ tới content. Provider nhúng bên trong để mỗi tooltip
// tự cấp context (không buộc consumer bọc Provider ở app root).
//
// Slot mặc định là trigger: consumer phải truyền một phần tử tương tác
// (button…), asChild gắn hành vi hover/focus lên đúng phần tử đó.
//
// Attrs của consumer (id, data-*, class) trúng TooltipContent.
defineOptions({ name: 'EcomaTooltip', inheritAttrs: false });

const { side = 'top', delayDuration = undefined } = defineProps<TooltipProps>();

const attrs = useAttrs();
const contentAttrs = computed(() => attrs);
</script>

<template>
  <TooltipProvider :delay-duration="delayDuration">
    <TooltipRoot>
      <TooltipTrigger as-child>
        <slot />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          v-bind="contentAttrs"
          :side="side"
          :side-offset="4"
          :class="tooltipContentVariants()"
        >
          <slot name="content" />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
