# Component Contract — UI Primitives

Hợp đồng bắt buộc cho mọi primitive tại `libs/ui/primitives/<name>/`. Mục đích: mỗi primitive là một Nx project độc lập lập trình được, cùng một hình dạng API để composition (Field v.v.) và consumer không phải đoán. `tools/workbenches/storybook/docs/accessibility.md` ràng buộc riêng phần accessibility; tài liệu này ràng buộc phần kỹ thuật còn lại.

## Project Layout

- Sinh project bằng generator, không copy tay: `npx nx g @ecoma-io/nx-plugin-generators:ui-component <name> --description="..."`. Generator tự đăng ký path trong `tsconfig.base.json` và dependency `ui-<name>` vào `tools/workbenches/storybook`.
- Tên project `ui-<name>`, import qua package name `@ecoma-io/ui-<name>` (stories tiêu thụ đúng như app thật).
- Một entry công khai duy nhất `src/index.ts`; không umbrella package, không deep-import cho consumer.

## File Structure

```text
src/
  index.ts           # export công khai duy nhất
  index.test.ts      # assert đúng surface export
  lib/
    <name>.vue       # SFC duy nhất của primitive
    <name>.variants.ts  # class Tailwind theo variant/size (pattern của button.variants.ts)
    <name>.stories.ts   # stories + browser tests (5 nhóm, xem accessibility.md)
```

Unit test đặt cạnh nguồn thử (`*.test.ts`), chạy jsdom/happy-dom qua vitest config do generator cấp. Test toán học thuần không cần DOM đặt như module riêng (pattern `contrast.test.ts`).

## Component API

- Vue 3 SFC `<script setup lang="ts">`, `defineOptions({ name: 'Ecoma<Name>' })`.
- Props: `interface Props` khai báo tường minh trong SFC; `withDefaults` thay vì giá trị ngầm.
- Controlled + uncontrolled: `v-model` qua `defineModel` khi primitive giữ giá trị; uncontrolled là mặc định native (consumer không bắt buộc controlled).
- Attr fallthrough không chặn: `class`/`style` merge đúng (nối chuỗi, không ghi đè), attrs còn lại (`id`, `type`, `placeholder`, `aria-*`, event listener) đi thẳng vào phần tử gốc qua `inheritAttrs` mặc định — KHÔNG tự bọc thêm phần tử div ngoài phần tử điều khiển, để label/for và selector của consumer trúng đúng control.
- Variant/size: hàm `xVariants()` trong `<name>.variants.ts`, `as const satisfies Record<string, string>`; chỉ dùng semantic token của Foundation qua class Tailwind (`bg-*`, `text-*`, `outline-ring`) — cấm hardcode màu/hex/oklch trong component.
- Focus visible: đồng bộ pattern Button — `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`.

## Semantics & Dependencies

- Native element trước: `<input>`, `<textarea>`, `<label>`, `<select>` dùng phần tử thuần khi đủ (không bọc reka-ui khi native đã đáp ứng).
- `reka-ui` chỉ cho pattern native không đủ: dialog, tooltip, select (listbox), checkbox/radio/switch (khi cần form integration qua `VisuallyHiddenInput`). Cấm Radix Vue. Không thêm dependency mới; một primitive không có "wrapper vô nghĩa" — phải có contract riêng đáng kể so với phần tử native.
- **Portal theme**: reka-ui portal panel ra ngoài component tree (dialog overlay/content, tooltip content, select listbox mount dưới `document.body`). Vì custom properties của token kế thừa qua DOM tree, theme class (`.dark` v.v.) phải đặt trên một ancestor CỦA `document.body` (thẻ `html`, `body`, hoặc app shell trực tiếp dưới body) — đặt `.dark` trên một `div` inner bất kỳ KHÔNG ảnh hưởng panel portaled: panel nhận giá trị light. Stories portal-based phải đặt theme qua class trên html/body, không qua wrapper.

## Form Participation

- Input/textarea: tham gia form thuần native (`name` qua attr fallthrough).
- Primitive không native-form (checkbox/radio/switch qua reka-ui): nhận prop `name` và forward vào hidden input của reka-ui; Field composite (Phase sau) không dựng form-state framework — chỉ association label/description/error.

## Accessibility

- Mọi primitive áp dụng toàn bộ quy tắc trong `accessibility.md`: 5 nhóm story, ma trận WCAG 2.2 có bằng chứng, axe `test: 'error'` toàn stories, guard lỗi runtime toàn cục.
- Association label/control là nghĩa vụ của composition (Field) nhưng primitive phải làm nó khả thi: nhận `id` từ ngoài, không sinh id nội trừ khi reka-ui yêu cầu.

## Language

Theo `AGENTS.md`: comment/JSDoc tiếng Việt, test title tiếng Anh, mọi chuỗi runtime tiếng Anh.

## Sound Effects

Component tương tác phát âm qua sound foundation của `@ecoma-io/ui-foundation` (`playSound('<preset>')` gắn trên root control, preset: `click`/`toggle`/`check`/`select`). Quy ước, preset map và danh sách component tích hợp/không tích hợp xem `sound.md`.
