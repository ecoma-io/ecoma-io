# Sound Standard — UI Foundation & Primitives

Hiệu ứng âm thanh tương tác của hệ thống UI Ecoma, áp dụng cho `libs/ui/**`. Sound foundation định nghĩa tại `libs/ui/foundation/src/sound/sound.ts`, tổng hợp âm bằng Web Audio API — không file âm thanh, không phụ thuộc runtime mới, không context riêng cho từng component. Storybook là môi trường xác minh tập trung (stories colocated, chạy như browser tests qua project `storybook`).

> Âm thanh là feedback của một tương tác có ý nghĩa, không phải trang trí: chỉ phát trong event do người dùng thật gây ra (pointer click, Enter/Space trên control focus). Không phát cho hover, focus, open bằng code, hay state change từ xa.

## Public API

| Hàm                        | Vai trò                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `playSound(preset)`        | Phát một preset. Không bao giờ ném lỗi, không bao giờ chờ UI; thất bại âm thanh là no-op. |
| `setSoundEnabled(enabled)` | Bật/tắt toàn cục. Mặc định bật.                                                           |
| `setSoundVolume(volume)`   | Âm lượng toàn cục 0–1 (clamp; mặc định 0.4). Giá trị không hữu hạn bị bỏ qua.             |
| `soundPresetNames`         | Danh sách preset, dùng cho type `SoundPresetName`.                                        |

`playSound` nhận tên preset — UI component **không** đụng vào `AudioContext`, oscillator hay gain; toàn bộ lifecycle nằm trong foundation.

## Presets

| Preset   | Âm                           | Consumer                   |
| -------- | ---------------------------- | -------------------------- |
| `click`  | Blip quét xuống 1800→1100 Hz | Button, Select trigger     |
| `toggle` | Blip quét lên 600→950 Hz     | Switch                     |
| `check`  | Blip quét xuống 1500→1000 Hz | Checkbox, Radio-group item |
| `select` | Ping 2000 Hz (không quét)    | Select item                |

Mỗi tone kéo dài dưới 100ms với envelope attack 8ms + decay mũ — click lặp không gây ồn, không "pop".

## AudioContext lifecycle

1. **Khởi tạo lười trong lời phát đầu tiên**, bên trong handler click — nằm trong user activation thật, không async phía trước nên activation không bị mất; không vấp autoplay policy.
2. **Một context dùng chung** cho cả app, đọc constructor từ `window` tại từng lời phát (SSR không có `window` → no-op; test có thể thay constructor).
3. `suspended`/`interrupted` → gọi `resume()` (promise void + catch, không unhandled rejection); `closed` → dựng lại; constructor thiếu/ném lỗi → no-op và thử lại ở lần phát sau.
4. **Throttle 60ms mỗi preset**: click dồn dập không dồn âm; dấu timestamp chỉ ghi sau khi scheduling thành công nên lỗi không "nuốt" lần phát hợp lệ tiếp theo.

## Component integration conventions

- Gắn `@click="playSound('<preset>')"` trên root control; listener `@click` của consumer được Vue merge — cả hai cùng chạy, không nuốt event.
- Control `disabled` không sinh click event (native) → tự động im lặng, không cần check nào trong component.
- Keyboard (Enter/Space trên button) sinh click event native → phát âm như pointer.
- Không thêm prop sound cho component; opt-out toàn cục là việc của app qua `setSoundEnabled(false)`.

### Integrated components

| Component        | Preset             | Vị trí gắn                                |
| ---------------- | ------------------ | ----------------------------------------- |
| Button           | `click`            | Root `<button>` (`button.vue`)            |
| Switch           | `toggle`           | `SwitchRoot` (`switch.vue`)               |
| Checkbox         | `check`            | `CheckboxRoot` (`checkbox.vue`)           |
| Radio-group item | `check`            | `RadioGroupItem` (`radio-group-item.vue`) |
| Select           | `click` + `select` | Trigger và `SelectItem` (`select.vue`)    |

### Components not integrated (intentional)

- **Dialog / Dropdown-menu**: lúc mở do click trigger — trigger là Button (asChild) đã phát `click`; thêm âm open/close là double âm. Đóng bằng Esc/outside-click không phải click thật và người dùng đang chủ động rời ngữ cảnh — âm đóng chỉ gây nhiễu.
- **Tabs**: trigger là button (đã có `click` nếu dùng Button); âm tab riêng là redundant.
- **Tooltip / Toast / Input / Textarea / Combobox**: hover/toast tự động/khiến gõ phím không phải tương tác đáng phát âm.
- **Radio-group keyboard**: chọn bằng mũi tên do root điều phối nội bộ (không sinh click) — người dùng keyboard không nghe âm chọn; đây là giới hạn đã chấp nhận, không hack bằng nghe model change (không phân biệt được user-driven hay programmatic).

## Reduced Motion & Accessibility

Âm thanh không ràng buộc bởi `prefers-reduced-motion` (motion ≠ sound; không có chính sách product nào giảm âm theo motion). Âm chỉ là kênh phụ — mọi feedback chính (state, aria-checked, focus) không bao giờ phụ thuộc vào âm thanh; âm thanh bị tắt/thất bại không đổi hành vi UI.

Xác minh: story `SoundPresets` (Foundation/Sound) và `ClickSound` (Primitives/Button) chạy trong Chromium thật qua browser tests — đếm oscillator qua patch `createOscillator`, assert disabled không phát.
