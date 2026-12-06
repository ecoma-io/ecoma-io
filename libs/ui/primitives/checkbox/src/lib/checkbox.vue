<script setup lang="ts">
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui';
import { Minus, Check } from '@lucide/vue';
import { playSound } from '@workspace/ui-foundation';
import {
  checkboxVariants,
  checkboxIconVariants,
  checkboxIndicatorVariants,
  type CheckboxProps,
} from './checkbox.variants';

// reka-ui cấp role="checkbox", aria-checked (true/false/"mixed"), Space/Enter
// toggle và tabindex đúng; component này chỉ bọc style token + size + icon.
// Attrs ngoài (id, aria-*, event listener) fallthrough qua CheckboxRoot vào
// phần tử button gốc, label[for] của consumer trúng đúng control.
//
// `name` được reka-ui forward vào VisuallyHiddenInput (form participation)
// đúng contract; primitive không tự dựng hidden input.
//
// Handler @click nội tại chỉ phát sound preset 'check' qua sound foundation;
// nút checkbox là button native nên Space/Enter cũng sinh click, và disabled
// không sinh event nào, dùng click là phủ đủ mọi cách kích hoạt, kể cả chuyển
// indeterminate → checked. reka forward listener này xuống button gốc, còn
// listener @click của consumer được Vue merge, cả hai cùng chạy.
defineOptions({ name: 'EcomaCheckbox' });
const {
  size = 'default',
  disabled = false,
  name,
  required,
} = defineProps<CheckboxProps>();

const model = defineModel<boolean | 'indeterminate'>();
</script>

<template>
  <CheckboxRoot
    v-model="model"
    :class="checkboxVariants({ size })"
    :disabled="disabled"
    :name="name"
    :required="required"
    @click="playSound('check')"
  >
    <CheckboxIndicator :class="checkboxIndicatorVariants()">
      <!-- Model cập nhật cả uncontrolled (defineModel local) nên icon đúng
           trạng thái trong mọi mode dùng. -->
      <Minus
        v-if="model === 'indeterminate'"
        :class="checkboxIconVariants({ size })"
      />
      <Check v-else :class="checkboxIconVariants({ size })" />
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
