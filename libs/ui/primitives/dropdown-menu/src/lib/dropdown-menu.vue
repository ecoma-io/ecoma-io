<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui';
import {
  dropdownMenuContentVariants,
  dropdownMenuItemVariants,
  dropdownMenuTriggerVariants,
  type DropdownMenuProps,
} from './dropdown-menu.variants';

// Attrs của consumer (id, aria-*, event listener) phải trúng TRIGGER,
// control người dùng tương tác, chứ không phải Root (provider). Tắt
// inheritAttrs và bít $attrs tường minh lên DropdownMenuTrigger.
defineOptions({ name: 'EcomaDropdownMenu', inheritAttrs: false });

// reka-ui cấp role="menu"/menuitem, aria-haspopup="menu" + aria-expanded trên
// trigger, điều hướng mũi tên + typeahead, Escape/Outside-click đóng. Panel
// render qua DropdownMenuPortal (bình thường và mong đợi, cần để nổi đúng).
const { label, disabled = false, items } = defineProps<DropdownMenuProps>();

// Controlled open qua v-model:open (tùy chọn: dashboard cần đóng menu sau
// hành động async); không bắt buộc, reka tự quản uncontrolled.
const open = defineModel<boolean>('open');

const model = defineModel<string>();
</script>

<template>
  <!-- modal=false: menu KHÔNG khoá trang (không aria-hidden/pointer-events
       none lên nội dung xung quanh); dashboard cần tương tác song song với
       menu mở, và modal=true của reka gây violation axe aria-hidden-focus
       (trigger vẫn focusable trong subtree bị ẩn). Escape/outside-click vẫn
       đóng; focus không bị nhốt trong menu. -->
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger
      v-bind="$attrs"
      :disabled="disabled"
      :class="dropdownMenuTriggerVariants()"
    >
      {{ label }}
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :side-offset="4"
        align="start"
        :class="dropdownMenuContentVariants()"
      >
        <DropdownMenuItem
          v-for="item in items"
          :key="item.value"
          :disabled="item.disabled"
          :class="dropdownMenuItemVariants()"
          @select="model = item.value"
        >
          {{ item.label }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
