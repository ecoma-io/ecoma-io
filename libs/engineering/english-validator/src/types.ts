export type Verdict = 'ALLOW' | 'BLOCK' | 'REVIEW';

export type FindingLayer = 'script' | 'diacritic' | 'format' | 'emoji' | 'word';

export interface Finding {
  /**
   * Tầng phát hiện: script (văn tự bị cấm), diacritic (dấu), format (ký tự
   * vô hình/bidi - ngoại lệ bảo mật), emoji (ký tự emoji - chỉ khi blockEmoji),
   * word (từ vựng).
   */
  layer: FindingLayer;
  /** Ký tự hoặc từ vi phạm (nếu có). */
  token?: string;
  /** Mã ngôn ngữ nghi vấn: 'vi', 'es', 'fr', ... */
  language?: string;
  /** Mô tả lý do bằng tiếng Anh, dành cho developer đọc. */
  detail: string;
}

export interface Result {
  verdict: Verdict;
  findings: Finding[];
}
