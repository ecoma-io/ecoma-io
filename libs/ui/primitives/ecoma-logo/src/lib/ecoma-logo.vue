<!--
  `EcomaLogo`: render primary horizontal logo của ecoma.io.

  Vì sao **inline SVG** thay vì `<img>`: `<img>` đóng gói SVG thành tài liệu
  riêng, nên `fill` bị nướng thành hex bên trong file và CSS của trang không
  chạm vào được. Inline SVG dùng chung document với trang nên `fill` nhận
  được design token của app: mark theo `fill-brand-primary`
  (`--color-brand-primary`, xanh thương hiệu), wordmark theo
  `fill-foreground` (`--color-foreground`, màu chữ chính, qua đó wordmark
  đọc được ở cả light và dark theme thay vì hex cứng `#161616` của artwork
  gốc, vốn gần như tịt trên nền tối).

  `<style>` của file nguồn (`.a{fill:#006aff}`/`.b{fill:#161616}`) **không**
  được mang sang: đưa nguyên si vào DOM sẽ leak style generic (`.a`/`.b`) ra
  toàn trang. Bỏ `<style>` khỏi markup giải quyết đúng cái lo đó mà vẫn giữ
  được khả năng đổi màu, xem `logo-artwork.ts` vì sao không dùng `v-html`.

  API tối giản: `alt` duy nhất (accessibility). Component tự render kích
  thước nội tại của artwork (160×46, hằng trong `logo-artwork.ts`) nên logo
  hiện đúng tỉ lệ ngay cả khi consumer không set CSS. Attribute fallthrough
  cho mọi attr còn lại của consumer (class, style, aria-*, data-*…), NGOẶC
  TRỪ nhóm bị filter trong `svgAttrs`: `src`/`srcset`/`imagesrcset` (artwork
  inline là source of truth, không có nguồn ảnh nào để thay) và
  `width`/`height` (override một mình một trong hai làm méo artwork; đổi cỡ
  chỉ qua CSS, ví dụ `class="h-6 w-auto"`: CSS thắng presentation attribute).
  Component không tự thêm margin, không bọc link, không đọc router; brand
  link là việc của consumer.

  RTL: khi document (hoặc một tổ tiên) mang `[dir='rtl']`, thứ tự mark ↔
  wordmark ĐẢO NGƯỢC qua dịch chuyển thuần CSS của hai `<g>`; mark rời sang
  mép phải, wordmark sang mép trái, phản chiếu qua tâm viewBox. Vì là pure
  CSS (không đọc `document.dir`, không prop mới) nên markup SSR như nhau ở
  cả hai hướng, không có nguy cơ hydration mismatch; máy không hỗ trợ
  `transform` trên phần tử SVG chỉ đơn giản giữ thứ tự LTR (suy thoái vô
  hại). KHÔNG soi gương nét (`scaleX(-1)`): wordmark là chữ Latin "ecoma".
  Số liệu và cách suy ra hai hằng dịch xem `logo-artwork.ts`; spec
  `ecoma-logo.rtl-geometry.test.ts` ghim literal CSS khớp hằng TS.
-->
<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import {
  ECOMA_LOGO_INTRINSIC_HEIGHT,
  ECOMA_LOGO_INTRINSIC_WIDTH,
  ECOMA_LOGO_MARK_PATH,
  ECOMA_LOGO_VIEWBOX,
  ECOMA_LOGO_WORDMARK_PATH,
} from './logo-artwork';

// Tự quản fallthrough: mọi attr của consumer đi thẳng vào `<svg>` qua
// `svgAttrs` (có lọc), thay vì cơ chế mặc định của Vue.
defineOptions({ inheritAttrs: false });

// Destructure props từ `defineProps` (rule `vue/define-props-destructuring`):
// Vue 3.5 reactive props destructure giữ được reactivity trong template.
// Một prop duy nhất, đủ cho accessibility, vừa rule `vue/max-props` (max 1).
const { alt = 'ecoma.io' } = defineProps<{
  /** Văn bản thay thế, bắt buộc có ý nghĩa, logo ngữ nghĩa là brand. */
  readonly alt?: string;
}>();

const attrs = useAttrs();

// `useAttrs()` trả Proxy over `instance.attrs` (shallowReactive, Vue mutate
// in-place + trigger) nên `computed` re-evaluate đúng khi consumer đổi binding
// động. Biến lọc đặt tên tiền tố `_` theo convention lint (`varsIgnorePattern`),
// vì chúng chỉ tồn tại để tách attr khỏi rest sibling.
const svgAttrs = computed<Record<string, unknown>>(() => {
  const {
    src: _src,
    srcset: _srcset,
    imagesrcset: _imagesrcset,
    width: _width,
    height: _height,
    ...rest
  } = attrs;
  return rest;
});
</script>

<template>
  <!--
    `focusable="false"`: logo nằm trong link sẵn có, không cần thêm một tab
    stop vào tab order (là SVG inline, một số engine/AT cũ vẫn coi là
    focusable). `aria-label` thay cho `alt` của `<img>`: `<svg>` không có
    `alt`, nên accessible name phải đến từ ARIA; `role="img"` để AT nhìn
    thấy name đó thay vì coi SVG là nhóm graphics trừu tượng.
  -->
  <svg
    :viewBox="ECOMA_LOGO_VIEWBOX"
    :width="ECOMA_LOGO_INTRINSIC_WIDTH"
    :height="ECOMA_LOGO_INTRINSIC_HEIGHT"
    role="img"
    :aria-label="alt"
    focusable="false"
    class="ecoma-logo"
    v-bind="svgAttrs"
  >
    <!--
      Hai `<g>` là móc để CSS địa chỉ từng nửa logo khi đổi hướng RTL (xem
      `<style scoped>` dưới). Class `fill-*` vẫn nằm trên `path`, việc bọc
      `<g>` không đổi cách tô màu.
    -->
    <g class="ecoma-logo-mark">
      <path
        :d="ECOMA_LOGO_MARK_PATH"
        fill-rule="evenodd"
        class="fill-brand-primary"
      />
    </g>
    <g class="ecoma-logo-wordmark">
      <path :d="ECOMA_LOGO_WORDMARK_PATH" class="fill-foreground" />
    </g>
  </svg>
</template>

<style scoped>
/*
  RTL: đổi THỨ TỰ mark ↔ wordmark bằng dịch ngang thuần CSS; KHÔNG đọc
  `document.dir` bằng JS (tránh hydration risk), KHÔNG prop mới, KHÔNG soi
  gương nét (cấm mọi hàm scale âm trong khối style này: lật theo trục đứng làm
  chữ Latin "ecoma" đọc ngược; lý do chi tiết xem comment đầu file). Selector
  `[dir='rtl']` khớp `<html dir='rtl'>` (hoặc bất kỳ tổ tiên nào).

  Vì sao DÙNG CSS nesting thay vì viết phẳng `:global([dir='rtl']) .ecoma-logo-mark`:
  trong `<style scoped>` của Vue, `:global()` nuốt trọn selector chứa nó,
  nên dạng phẳng biên dịch thành `[dir='rtl'] { … }` và MẤT hẳn class group, rule
  bắn vào mọi phần tử trong trang RTL. Viết lồng nhau thì `:global()` chỉ gói
  phần tổ tiên, class bên trong vẫn được gắn `[data-v-*]` của component, nên chỉ
  hai `<g>` của logo nhận transform.

  Trình duyệt không hỗ trợ CSS nesting chỉ là bỏ nguyên rule này: logo giữ thứ
  tự LTR (suy thoái vô hại, cùng hạng mục với trường hợp không hỗ trợ
  `transform` trên SVG).

  `transform` trên phần tử con của SVG tính theo user units của viewBox, nên
  hai số dưới đây đúng bằng hằng địa lý trong `logo-artwork.ts` (được TÍNH từ
  bbox từng nhóm: `t = W − min − max`: dịch `[a, b]` về `[W−b, W−a]`, phản
  chiếu qua tâm viewBox, bảo toàn khoảng hở giữa mark và wordmark). CSS không
  đọc được hằng TS nên số được hardcode tại đây; spec
  `ecoma-logo.rtl-geometry.test.ts` ghim literal CSS khớp hằng TS từng ký tự;
  đổi artwork phải cập nhật cả hai cùng lúc.
*/
:global([dir='rtl']) {
  .ecoma-logo-mark {
    transform: translateX(361.433px);
  }

  .ecoma-logo-wordmark {
    transform: translateX(-111.567px);
  }
}
</style>
