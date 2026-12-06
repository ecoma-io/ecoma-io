<script setup lang="ts">
import { playSound } from '@workspace/ui-foundation';
import { RadioGroupIndicator, RadioGroupItem } from 'reka-ui';
import {
  radioGroupItemVariants,
  radioGroupDotVariants,
  radioGroupIndicatorVariants,
} from './radio-group.variants';

// Item của nhóm radio: reka-ui cấp role="radio", aria-checked, data-state và
// tham gia roving focus (mũi tên lên/xuống trái/phải do root điều phối).
// Attrs ngoài (id, aria-*) fallthrough vào phần tử button gốc để label[for]
// của consumer trúng đúng item.
//
// Âm preset 'check' chỉ gắn trên click (bật bằng con trỏ): item disabled không
// sinh event click nên tự im lặng. reka-ui điều phối chọn bằng mũi tên ở root
// (roving focus) KHÔNG synthesize click, chọn bàn phím cố tình không âm
// (hạn chế đã chấp nhận); không hook model vì thay đổi lập trình cũng sẽ kêu.
defineOptions({ name: 'EcomaRadioGroupItem' });
interface RadioGroupItemProps {
  /** Giá trị của item khi được chọn (đẩy lên model của RadioGroup). */
  value: string;
  size?: 'sm' | 'default' | 'lg';
  disabled?: boolean;
}

const {
  value,
  size = 'default',
  disabled = false,
} = defineProps<RadioGroupItemProps>();
</script>

<template>
  <RadioGroupItem
    :value="value"
    :disabled="disabled"
    :class="radioGroupItemVariants({ size })"
    @click="playSound('check')"
  >
    <RadioGroupIndicator :class="radioGroupIndicatorVariants()">
      <span :class="radioGroupDotVariants({ size })" />
    </RadioGroupIndicator>
  </RadioGroupItem>
</template>
