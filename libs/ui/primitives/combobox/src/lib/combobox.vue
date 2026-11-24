<script setup lang="ts">
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
} from 'reka-ui';
import { Check, ChevronDown } from '@lucide/vue';
import {
  comboboxAnchorVariants,
  comboboxContentVariants,
  comboboxEmptyVariants,
  comboboxInputVariants,
  comboboxItemVariants,
  comboboxTriggerVariants,
  type ComboboxProps,
} from './combobox.variants';

// Attrs của consumer (id, aria-*, event listener) phải trúng INPUT, control
// người dùng gõ vào, chứ không phải Root (provider). Tắt inheritAttrs và
// bít $attrs tường minh lên ComboboxInput.
defineOptions({ name: 'EcomaCombobox', inheritAttrs: false });

// reka-ui cấp role="combobox" trên input (ARIA 1.2), listbox/option khi mở,
// điều hướng mũi tên + typeahead, lọc theo text người dùng gõ (filter mặc
// định: mục không khớp bị VỊT khỏi DOM). Panel render qua ComboboxPortal
// (bình thường và mong đợi, cần để nổi đúng).
const {
  placeholder,
  disabled = false,
  items,
  emptyText = 'No results found',
} = defineProps<ComboboxProps>();

// Controlled open (tùy chọn); không bắt buộc, reka tự quản uncontrolled.
const open = defineModel<boolean>('open');

const model = defineModel<string>();
</script>

<template>
  <ComboboxRoot v-model="model" v-model:open="open" :disabled="disabled">
    <ComboboxAnchor :class="comboboxAnchorVariants()">
      <ComboboxInput
        v-bind="$attrs"
        :placeholder="placeholder"
        :class="comboboxInputVariants()"
      />
      <ComboboxTrigger :class="comboboxTriggerVariants()">
        <!-- Chevron xoay theo open model (anchor của reka KHÔNG phản chiếu -->
        <!-- data-state như Select), duration-micro, phản hồi tức thời. -->
        <ChevronDown
          :class="[
            'size-4 opacity-50 transition-transform duration-micro motion-reduce:transition-none',
            open ? 'rotate-180' : '',
          ]"
        />
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxPortal>
      <ComboboxContent
        position="popper"
        :side-offset="4"
        :class="comboboxContentVariants()"
      >
        <ComboboxItem
          v-for="item in items"
          :key="item.value"
          :value="item.value"
          :disabled="item.disabled"
          :class="comboboxItemVariants()"
        >
          <span class="truncate">{{ item.label }}</span>
          <ComboboxItemIndicator class="absolute right-2 flex">
            <Check class="size-4" aria-hidden="true" />
          </ComboboxItemIndicator>
        </ComboboxItem>
        <ComboboxEmpty :class="comboboxEmptyVariants()">
          {{ emptyText }}
        </ComboboxEmpty>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
