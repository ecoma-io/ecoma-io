<script setup lang="ts">
import { computed, provide, reactive, useId } from 'vue';
import { FIELD_CONTEXT_KEY, type FieldContext } from './field-context';
import { fieldRootVariants, type FieldProps } from './field.variants';

// Field composite: root cung cấp context (id, describedBy, invalid) qua
// provide() cho FieldLabel/FieldDescription/FieldError, VÀ qua slot scope
// cho control của consumer. Association label/control deterministic: id
// duy nhất do root sinh (useId, Vue 3.5); consumer chỉ cần spread scope
// vào control (v-bind="field"), không bao giờ hardcode id.
defineOptions({ name: 'EcomaField' });

const props = defineProps<FieldProps>();

// useId trả định danh ổn định suốt vòng đời instance (SSR-hydrate an toàn);
// prop id khi được cung cấp ghi đè, lúc đó consumer tự quản association.
const fieldId = props.id ?? useId();

// Mỗi loại phần tử con đăng ký id DOM của nó. describedBy tổng hợp theo thứ
// tự ổn định: description trước, error sau (gợi ý trước, báo lỗi sau, theo
// đề xuất WCAG). Chỉ id ĐANG render được đưa vào: FieldError render null khi
// không có lỗi, đưa id ẩn vào sẽ tạo IDREF treo (axe bắt dangling). Set
// BỌC reactive: computed của Vue không track Set thường, chỉ track qua
// proxy reactive (Set.add/delete kích hoạt lại computed).
const registeredIds = reactive<Record<'description' | 'error', Set<string>>>({
  description: new Set(),
  error: new Set(),
});

const describedBy = computed(() => {
  const ids = [...registeredIds.description, ...registeredIds.error];
  return ids.length > 0 ? ids.join(' ') : undefined;
});

const invalid = computed(() => props.invalid === true);

const context: FieldContext = {
  id: fieldId,
  describedBy: () => describedBy.value,
  invalid: () => invalid.value,
  register: (kind, id) => {
    registeredIds[kind].add(id);
  },
  unregister: (kind, id) => {
    registeredIds[kind].delete(id);
  },
};

provide(FIELD_CONTEXT_KEY, context);
</script>

<template>
  <div :class="fieldRootVariants()">
    <slot :id="fieldId" :described-by="describedBy" :invalid="invalid" />
  </div>
</template>
