export type Verdict = 'ALLOW' | 'BLOCK' | 'REVIEW';

export type FindingLayer = 'script' | 'letter' | 'format' | 'emoji' | 'word';

export interface Finding {
  layer: FindingLayer;
  /** Ký tự hoặc từ vi phạm (nếu có). */
  token?: string;
  /**
   * Mã ngôn ngữ liên quan: mã wordlist của english-validator ('es', 'fr',
   * ...) hoặc 'vi' khi finding báo thiếu tỷ lệ tiếng Việt tối thiểu.
   */
  language?: string;
  /** Mô tả lý do bằng tiếng Anh, dành cho developer đọc. */
  detail: string;
}

export interface Result {
  verdict: Verdict;
  findings: Finding[];
}
