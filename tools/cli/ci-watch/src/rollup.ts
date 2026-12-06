/**
 * Chuẩn hoá + phân loại `statusCheckRollup` của một PR.
 *
 * Module thuần (không IO): toàn bộ logic "khi nào mới là terminal" tập trung
 * ở đây để test được đầy đủ. Mỗi loại bẫy sinh verdict sai đều được code hoá
 * thành test: test bằng status chứ không dùng conclusion (rerun mid-flight), terminal
 * phải có ít nhất một check, COMPLETED thiếu conclusion là ambiguous.
 */

export interface CheckNode {
  name: string;
  /** QUEUED | IN_PROGRESS | WAITING | PENDING | COMPLETED (StatusContext được map vào cùng bộ giá trị). */
  status: string;
  /** Conclusion nếu có; null khi chưa terminal hoặc COMPLETED không rõ kết quả. */
  conclusion: string | null;
}

/** Trạng thái "đang chạy": kết luận của check này CHƯA hợp lệ dù conclusion có thể còn giá trị cũ. */
const ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  'QUEUED',
  'IN_PROGRESS',
  'WAITING',
  'PENDING',
]);

const FAILING_CONCLUSIONS: ReadonlySet<string> = new Set([
  'FAILURE',
  'ERROR',
  'TIMED_OUT',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
]);

/**
 * Conclusion "không xanh nhưng không phải thất bại thật"; thường bị huỷ theo
 * một check anh em fail-fast. Phải tách bucket riêng: gộp vào failing khiến
 * agent đi debug một check chưa từng chạy tới cùng.
 */
const CANCELLED_CONCLUSIONS: ReadonlySet<string> = new Set(['CANCELLED']);

export interface RawRollupNode {
  __typename?: string;
  /** Tên của CheckRun; unknown vì JSON từ wire không đảm bảo kiểu. */
  name?: unknown;
  /** Tên của StatusContext (field của nó gọi là `context`, không phải `name`). */
  context?: unknown;
  status?: string | null;
  conclusion?: string | null;
  state?: string | null;
}

/**
 * Map state của StatusContext (commit status cũ) về shape CheckNode.
 * @param name - Tên context.
 * @param state - EXPECTED | PENDING | SUCCESS | FAILURE | ERROR.
 * @returns CheckNode tương ứng với state.
 */
function statusContextToCheck(name: string, state: string): CheckNode {
  switch (state) {
    case 'SUCCESS':
      return { name, status: 'COMPLETED', conclusion: 'SUCCESS' };
    case 'FAILURE':
      return { name, status: 'COMPLETED', conclusion: 'FAILURE' };
    case 'ERROR':
      return { name, status: 'COMPLETED', conclusion: 'ERROR' };
    default:
      return { name, status: 'PENDING', conclusion: null };
  }
}

/**
 * Chuẩn hoá một node union của statusCheckRollup.
 * @returns CheckNode; node lạ (không tên, typename không nhận dạng được) trả null để bỏ qua.
 */
export function normalizeRollupNode(raw: RawRollupNode): CheckNode | null {
  const name = raw.__typename === 'StatusContext' ? raw.context : raw.name;
  if (typeof name !== 'string' || name === '') return null;
  if (raw.__typename === 'StatusContext') {
    return statusContextToCheck(name, raw.state ?? 'PENDING');
  }
  // CheckRun (và mặc định phòng khi GitHub thêm typename mới có cùng field).
  const status = raw.status ?? 'PENDING';
  const conclusion = raw.conclusion ?? null;
  return { name, status, conclusion };
}

/** Kết quả phân loại một snapshot rollup. */
export interface RollupVerdict {
  total: number;
  /** Check chưa terminal; đánh giá bằng STATUS, không dùng conclusion. */
  active: string[];
  /** Check có conclusion đỏ thật (đã chạy và thất bại). */
  failing: string[];
  /** Check bị CANCELLED: không xanh nhưng chưa chắc là bug thật. */
  cancelled: string[];
  /** Số check thực sự chạy và pass (SUCCESS); 0 khi mọi check bị path-filter skip. */
  passed: number;
  /** Đang chạy nhưng còn đè conclusion cũ: dấu hiệu rerun mid-flight, conclusion cũ là stale. */
  rerunning: string[];
  /** COMPLETED mà conclusion null: ambiguous, không được tính terminal. */
  ambiguous: string[];
  /** total \> 0, không còn active, không còn ambiguous. */
  terminal: boolean;
  /** terminal và có check đỏ hoặc bị huỷ: không xanh, nhưng failing là chỗ debug. */
  failed: boolean;
}

/**
 * Phân loại rollup: terminal khi MỌI check đã kết thúc và không có gì ambiguous.
 *
 * Terminal test dùng status, không dùng conclusion: một check IN_PROGRESS đè
 * conclusion FAILURE cũ (rerun) chưa terminal dù "có đỏ"; chính shape này đã
 * khiến một watcher cũ đọc bảng `gh pr checks` và báo CI_FAIL trong lúc rerun
 * chưa xong.
 * @param checks - Danh sách check đã chuẩn hoá; rỗng → chưa đăng ký, không terminal.
 * @returns Verdict: terminal khi total \> 0, hết active và hết ambiguous.
 */
export function classifyRollup(checks: CheckNode[]): RollupVerdict {
  const active: string[] = [];
  const failing: string[] = [];
  const cancelled: string[] = [];
  const rerunning: string[] = [];
  const ambiguous: string[] = [];
  let passed = 0;

  for (const check of checks) {
    if (ACTIVE_STATUSES.has(check.status)) {
      active.push(check.name);
      if (check.conclusion !== null) rerunning.push(check.name);
      continue;
    }
    if (check.conclusion === null) {
      ambiguous.push(check.name);
      continue;
    }
    if (check.conclusion === 'SUCCESS') passed += 1;
    if (FAILING_CONCLUSIONS.has(check.conclusion)) failing.push(check.name);
    if (CANCELLED_CONCLUSIONS.has(check.conclusion)) cancelled.push(check.name);
  }

  const total = checks.length;
  const terminal = total > 0 && active.length === 0 && ambiguous.length === 0;
  return {
    total,
    active,
    failing,
    cancelled,
    passed,
    rerunning,
    ambiguous,
    terminal,
    failed: terminal && (failing.length > 0 || cancelled.length > 0),
  };
}
