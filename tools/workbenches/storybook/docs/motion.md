# Motion Standard — UI Foundation & Primitives

Tiêu chuẩn chuyển động của hệ thống UI Ecoma, áp dụng cho `libs/ui/**`. Motion tokens định nghĩa tại `libs/ui/foundation/src/styles/tokens.css`, ánh xạ vào Tailwind qua `libs/ui/foundation/src/styles/theme.css`, keyframe preset tại `libs/ui/foundation/src/styles/foundation.css`. Storybook là môi trường xác minh tập trung (stories colocated trong từng thư viện UI, chạy như browser tests qua project `storybook`).

> Sự khác biệt về màu theme không bao giờ là lý do để khác biệt về motion: motion tokens đặt trên `:root`, độc lập light/dark. Chuyển động phải phản hồi một hành động hoặc state change có ý nghĩa; không animate để trang trí.

## Motion Tokens

### Durations — `--ecoma-duration-*`

| Token        | Giá trị | Vai trò                                                                                               | Tailwind utility      |
| ------------ | ------- | ----------------------------------------------------------------------------------------------------- | --------------------- |
| `micro`      | 100ms   | Phản hồi vật lý nhỏ (thumb của Switch) — phải đọc như tức thời                                        | `duration-micro`      |
| `standard`   | 150ms   | Chuyển màu/ring trên control tương tác; **đồng thời là mặc định ngầm** của mọi utility `transition-*` | `duration-standard`   |
| `deliberate` | 250ms   | Entrance của overlay (Dialog) — có nhịp nhưng không cản trở thao tác                                  | `duration-deliberate` |

`standard` giữ đúng giá trị 150ms mặc định trước đây của Tailwind — việc central hoá không gây trôi timing. Mọi `transition-colors` hiện có của Button/Input/Textarea/Checkbox/Radio-group/Select-trigger/Switch-track kế thừa duration/easing từ token qua `--default-transition-duration`/`--default-transition-timing-function` trong `@theme inline`, **không cần thêm class**.

### Easings — `--ecoma-ease-*`

| Token      | Giá trị                        | Vai trò                                         | Tailwind utility |
| ---------- | ------------------------------ | ----------------------------------------------- | ---------------- |
| `standard` | `cubic-bezier(0.4, 0, 0.2, 1)` | Mặc định cho mọi transition (ease-in-out nhẹ)   | `ease-standard`  |
| `enter`    | `cubic-bezier(0, 0, 0.2, 1)`   | Entrances — tới nhanh, hạ cánh êm (decelerate)  | `ease-enter`     |
| `exit`     | `cubic-bezier(0.4, 0, 1, 1)`   | Exits — rời nhanh, không vướng víu (accelerate) | `ease-exit`      |

### Overlay presets — `animate-ecoma-*`

| Preset                      | Keyframes                    | Duration/Easing tiêu thụ | Consumer                                                                                                           |
| --------------------------- | ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `animate-ecoma-fade-in`     | opacity from 0               | standard + enter         | Dialog overlay, Tooltip content, Select content, Tabs content, Dropdown-menu content, Combobox content, Toast item |
| `animate-ecoma-fade-out`    | opacity to 0                 | standard + exit          | Dialog overlay, Toast item (EXIT)                                                                                  |
| `animate-ecoma-overlay-in`  | opacity from 0 + scale(0.97) | deliberate + enter       | Dialog content panel                                                                                               |
| `animate-ecoma-overlay-out` | opacity to 0 + scale(0.97)   | standard + exit          | Dialog content panel                                                                                               |

Quy ước quan trọng của preset: keyframes **chỉ khai báo `from`/`to` cho opacity** — base style của element không bao giờ set opacity. Nhờ đó khi animation bị tắt (reduced motion hoặc unmount sớm), element hiển thị đầy đủ ngay lập tức; không có trạng thái "mắc kẹt trong suốt".

`scale(0.97)` của overlay-in/out kế thừa ngôn ngữ overlay của shadcn/ui (zoom rất nhẹ, không bounce/overshoot/spring). Centering của Dialog dùng property `translate` của Tailwind v4, độc lập với `transform` được animate — panel không giật vị trí giữa chừng.

## Reduced Motion Contract

`prefers-reduced-motion: reduce` được xử lý **hoàn toàn bằng CSS, không JS**:

1. **Gate bằng `motion-safe:`** trên các class animate theo state (không dùng `motion-reduce:animate-none` đi kèm class animate khác): khi reduce, class không match selector nào → không có animation nào áp dụng → reka Presence thấy `animation-name: none` và unmount tức thời khi đóng.
   - Lý do bắt buộc dùng `motion-safe:`: Tailwind sort biến thể `data-[state=...]` **sau** `motion-reduce:` trong CSS phát sinh, nên `motion-reduce:animate-none` sẽ **thua** `data-[state=open]:animate-ecoma-overlay-in` khi cả hai cùng áp dụng. `motion-safe:` loại trừ xung đột thứ tự vì dưới reduce không có declaration nào của animation tồn tại.
2. **Transitions màu** giữ pattern hiện có: `motion-reduce:transition-none` trên từng element có `transition-*` (property-level kill — duration vẫn nằm trong computed nhưng không property nào được animate).
3. **Không mất state change**: bật/tắt Switch vẫn đổi `data-state`/`aria-checked` tức thời; listbox Select vẫn mở và chọn được bằng bàn phím; dialog vẫn mở/đóng tức thời. Motion bị bỏ, feedback thì không.
4. Không dùng duration ngắn hơn để "giảm" — tắt ở level property/animation. Không animation lặp vô hạn, parallax hay zoom lớn trong hệ thống này.

Xác minh: stories `ReducedMotion` (Foundation/Motion, Primitives/Dialog) emulate media thật qua CDP (`Emulation.setEmulatedMedia`) — không đọc source CSS để kết luận.

## Presence Timing (reka-ui overlays)

- Dialog **có enter và exit animation**: reka `usePresence` giữ element trong DOM cho đến `animationend` của exit (`unmountSuspended` → `ANIMATION_END`), focus trả về trigger sau khi unmount hoàn tất. Nội dung không biến mất khỏi accessibility tree giữa chừng.
- Tooltip và Select **chỉ có enter animation** (đóng phải tức thời — tooltip không được gây chớp khi rê qua nhiều trigger; select không được bắt người dùng đợi khi mở lại).
- **Bắt buộc gate animate class theo `data-state`** (kể cả enter-only): khi đóng, class ngừng match → computed `animation-name` về `none` → Presence rẽ nhánh unmount ngay. Nếu animate mount thuần (không gate state), Presence thấy animation name còn "gắn" trên element và treo ở `unmountSuspended` chờ `animationend` không bao giờ đến → element kẹt trong DOM. Lưu ý data-state của Tooltip là `delayed-open`/`instant-open`/`closed`, không phải `open`/`closed` như Dialog/Select.

## Component Motion Spec

| Component     | States/interactions                    | Motion                                                                                                                                                                                                                                      | Reduced motion                                                       |
| ------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Button        | hover/active/focus-visible             | `transition-colors` (standard ngầm)                                                                                                                                                                                                         | `motion-reduce:transition-none`                                      |
| Input         | focus ring, invalid border             | `transition-colors`                                                                                                                                                                                                                         | `motion-reduce:transition-none`                                      |
| Textarea      | như Input                              | `transition-colors`                                                                                                                                                                                                                         | `motion-reduce:transition-none`                                      |
| Checkbox      | focus, checked màu, indicator          | `transition-colors`; indicator fade-in enter-only (gate `data-[state=checked/indeterminate]`)                                                                                                                                               | indicator hiện ngay, biến mất tức thời khi uncheck                   |
| Radio-group   | highlight item, focus, dot             | `transition-colors`; dot fade-in enter-only (gate `data-[state=checked]`)                                                                                                                                                                   | dot hiện ngay, biến mất tức thời khi chuyển chọn                     |
| Switch        | track màu + thumb trượt                | track `transition-colors`; thumb `transition-transform duration-micro`                                                                                                                                                                      | không trượt — vị trí đổi tức thời qua data-state                     |
| Select        | trigger focus/chevron; listbox mở      | trigger `transition-colors`; chevron xoay 180° `duration-micro`; content fade-in enter-only                                                                                                                                                 | chevron về 0° trong section micro; listbox hiện ngay, đóng tức thời  |
| Dialog        | mở/đóng overlay + panel                | overlay fade in/out; content fade+scale in/out (Presence giữ đến animationend)                                                                                                                                                              | mở/đóng tức thời, vẫn đầy đủ nội dung                                |
| Tooltip       | hover/focus mở                         | content fade-in enter-only (gate `delayed-open`/`instant-open`)                                                                                                                                                                             | hiện ngay, đóng tức thời                                             |
| Tabs          | active trigger màu; content xuất hiện  | trigger `transition-colors duration-micro`; content fade-in enter-only (gate `data-[state=active]`)                                                                                                                                         | màu đổi tức thời; content hiện ngay, unmount tức thời khi chuyển tab |
| Dropdown-menu | trigger hover/focus + chevron; menu mở | trigger `transition-colors duration-micro`; chevron xoay theo `open` model `duration-micro`; content fade-in enter-only (modal=false, không exit animation)                                                                                 | màu/chevron tức thời; menu hiện ngay, đóng tức thời                  |
| Combobox      | anchor focus ring, chevron; listbox mở | anchor `transition-colors` (focus-within); chevron xoay theo `open` model `duration-micro` (anchor reka KHÔNG phát data-state); content fade-in enter-only                                                                                  | ring/chevron tức thời; listbox hiện ngay, đóng tức thời              |
| Toast         | toast vào/ra; close icon hover/focus   | enter fade-in + EXIT fade-out (cả hai gate motion-safe qua `data-[state=open/closed]`) — reka Presence giữ mounted đến animationend nên exit chạy trọn; close icon `transition-colors duration-micro`. Component ĐẦU TIÊN có exit animation | vào/ra tức thời ( Presence unmount ngay), icon đổi màu tức thời      |
| Badge         | tĩnh (status indicator)                | Không cần motion — không tương tác                                                                                                                                                                                                          | —                                                                    |
| Label         | tĩnh                                   | Không cần motion                                                                                                                                                                                                                            | —                                                                    |
| Field         | tĩnh (label/description/error)         | Không cần motion — lỗi không được animate che giấu                                                                                                                                                                                          | —                                                                    |
| Ecoma-logo    | tĩnh (brand mark)                      | Không cần motion — brand identity                                                                                                                                                                                                           | —                                                                    |

Lưu ý riêng của Switch: mirror RTL qua cặp `ltr:`/`rtl:` khớp bằng `:dir()` hoặc thuộc tính `[dir]` — subtree chỉ dựng RTL bằng CSS `direction: rtl` (không có thuộc tính `dir`) không kích hoạt biến thể, thumb sẽ không trượt. App nhúng cần đặt `dir` trên subtree khi target trình duyệt không hỗ trợ `:dir()`. Chi tiết trong comment `switch.variants.ts`.

### Deliberate non-motion decisions

Các trạng thái CHỦ ĐÍCH không có motion — ghi nhận để không bị đọc nhầm là bỏ sót:

- **Disabled snap** (`disabled:opacity-50`): opacity đổi tức thời, có chủ đích — feedback vô hiệu hoá phải ngay lập tức; opacity không nằm trong transitioned properties (Button pin bằng assertion `transition-property`).
- **Busy/loading**: các primitive chưa có API busy — ngoài scope của hệ motion hiện tại; khi thêm spinner/busy state sẽ wire vào token và bổ sung mục này (**cần quyết định** khi có nhu cầu thật).
- **Press/active feedback** (`active:`): chỉ Button có tier hover+active. Switch/Checkbox/Radio là control vật lý nhất nhưng chưa có press response — drift có chủ đích tạm thời (**cần quyết định** thiết kế trước khi thêm; không thêm scale/bounce theo policy).
- **Check↔Minus swap** của Checkbox khi vào/ra indeterminate: cắt cứng — hai icon trong cùng element Presence, animate icon swap không có giá trị cảm nhận.
- **Field error**: không animate lỗi (policy), kéo theo layout jump tức thời của nội dung dưới field — chấp nhận theo policy "lỗi không được che giấu".
- **Composition chưa phủ story**: select/tooltip bên trong dialog portal về body, kỳ vọng compose bình thường — chưa có story pin; thêm khi có use case thật.
- **Toast swipe**: đóng-khi-vuốt của reka hoạt động ở tầng JS (single-pointer, luôn có đường thoát bằng nút close); hiệu ứng translate-theo-tay chưa style (`shortcut:` tại toast.variants.ts — nâng khi cần feedback hình ảnh theo tay kéo).

## Exceptions and Extension Rules

- **Không tự hardcode duration/easing mới** trong component: mọi timing/easing thuộc motion system phải đi qua token. Trường hợp thực sự đặc thù phải ghi rõ lý do trong comment ngay tại class và nêu trong tài liệu này.
- **Không tạo global selector** ảnh hưởng motion ngoài ý muốn: keyframes preset là định nghĩa toàn cục có chủ đích (chỉ activity là animation-name gắn qua utility), không có `* { transition ... }` toàn cục.
- **Class phải là literal** — Tailwind scanner không thấy class ghép bằng template interpolation (`duration-${name}` không sinh utility).
- **Không thêm animation framework/runtime** (motion-one, GSAP, tailwindcss-animate…): keyframes thuần CSS + data-state của reka đủ cho nhu cầu hiện tại.

## Testing

- **Browser enforcement**: `Foundation/Motion` — `MotionContract` (mọi token resolve, default của `transition-*` đến từ token, preset đúng name/duration/easing, light ≡ dark), `TransitionRuns` (transition thật chạy đúng duration, đo qua `getAnimations().finished` — không fixed sleep), `ReducedMotion` (CDP emulation: transition bị kill ở property level, preset biến mất, feedback màu vẫn áp dụng tức thời).
- **Component stories**: Dialog `EnterExitMotion` (computed animation theo data-state, panel căn giữa giữa chừng, interrupt khi ENTER đang chạy — exit preset nhận quyền, exit giữ element trong a11y tree đến animationend, interrupt giữa exit — flip `open` khi Presence đang unmountSuspended — hồi sinh đúng preset in), Dialog `LongTitleAndDescription` (cuộn dọc trong panel), Dialog/Tooltip/Select `ReducedMotion`/`FadeInMotion`, Select chevron rotate 180°/0°, Checkbox/RadioGroup `IndicatorMotion` (fade-in gate data-state, unmount tức thời khi bỏ chọn), Switch `ThumbMotion` (duration-micro, RTL đảo hướng qua `dir` attr, reduce thì aria-checked vẫn đổi tức thời), Tabs `FadeInMotion`/`TriggerColorTransition` (content fade gate `data-[state=active]`, màu trigger micro), Dropdown-menu `FadeInMotion`/`TriggerColorTransition` (chevron xoay theo open model, menu đóng tức thời), Combobox `FadeInMotion`/`AnchorColorTransition` (chevron + focus-within ring trên nền opaque), Toast `FadeInFadeOutMotion` (exit fade-out ease-exit, item giữ đến animationend) và `ReducedMotionInstant` (enter LẪN exit đều 'none', gỡ ≤6 frames).
- **Unit**: `motion-tokens.test.ts` (không trùng tên/alias), `index.test.ts` pin public API.
- Chạy: `pnpm nx test storybook` (Chromium), `pnpm nx run-many -t test -p ui-foundation ui-dialog ui-tooltip ui-select ui-switch ui-tabs ui-dropdown-menu ui-combobox ui-toast`.

## References

- Accessibility standard: `tools/workbenches/storybook/docs/accessibility.md` (contrast của focus ring/hover, target size, 1.4.13 tooltip).
- Component contract: `tools/workbenches/storybook/docs/component-contract.md`.
