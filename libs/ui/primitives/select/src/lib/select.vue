<script setup lang="ts">
import { playSound } from '@workspace/ui-foundation';
import {
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui';
import { ChevronDown } from '@lucide/vue';
import {
  selectContentVariants,
  selectItemVariants,
  selectTriggerVariants,
  type SelectProps,
} from './select.variants';

// Attrs của consumer (id, aria-*, event listener) phải trúng TRIGGER, control
// mà người dùng tương tác, chứ không phải SelectRoot (chỉ là provider). Tắt
// inheritAttrs và bít $attrs tường minh lên SelectTrigger.
//
// Âm thanh qua sound foundation: trigger phát preset 'click' khi click, click
// là user activation thật (trigger disabled thì button không sinh event click);
// item phát preset 'select' khi click. Chọn item bằng bàn phím (mũi tên/Enter)
// do reka điều phối nội bộ, không tổng hợp event click → không phát âm: giới
// hạn đã chấp nhận. Không hook vào thay đổi model vì thay đổi lập trình cũng
// kêu. Listener @click trên template và onClick trong $attrs được Vue merge
// trên cùng element, cả hai cùng chạy.
defineOptions({ name: 'EcomaSelect', inheritAttrs: false });

// reka-ui cấp role="combobox" trên trigger, listbox/option khi mở, điều
// hướng mũi tên + typeahead, và ẩn input khi `name` được cung cấp. Component
// này bọc style token + composition mặc định (trigger + content inline);
// option khai báo qua prop `items`. Panel render qua SelectPortal (bình
// thường và mong đợi, cấu trúc reka cần nó để nổi đúng).
const {
  size = 'default',
  disabled = false,
  name,
  required,
  placeholder,
  items,
} = defineProps<SelectProps>();

const model = defineModel<string>();
</script>

<template>
  <SelectRoot
    v-model="model"
    :disabled="disabled"
    :name="name"
    :required="required"
  >
    <SelectTrigger
      v-bind="$attrs"
      :class="selectTriggerVariants({ size })"
      @click="playSound('click')"
    >
      <SelectValue :placeholder="placeholder" />
      <SelectIcon>
        <!-- Chevron xoay theo trạng thái mở (group-data của trigger),
             duration-micro, phản hồi đọc như tức thời. -->
        <ChevronDown
          class="size-4 opacity-50 transition-transform duration-micro motion-reduce:transition-none group-data-[state=open]:rotate-180"
        />
      </SelectIcon>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="4"
        :class="selectContentVariants()"
      >
        <SelectViewport>
          <SelectItem
            v-for="item in items"
            :key="item.value"
            :value="item.value"
            :disabled="item.disabled"
            :class="selectItemVariants({ size })"
            @click="playSound('select')"
          >
            <SelectItemText>{{ item.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
