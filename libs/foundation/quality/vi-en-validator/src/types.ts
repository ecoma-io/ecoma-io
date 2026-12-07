export type Verdict = 'ALLOW' | 'BLOCK' | 'REVIEW';

export type FindingLayer = 'script' | 'letter' | 'format' | 'word';

export interface Finding {
  layer: FindingLayer;
  /** Ký tự hoặc từ vi phạm (nếu có). */
  token?: string;
  /** Mã ngôn ngữ nghi vấn theo wordlist của english-validator: 'es', 'fr', ... */
  language?: string;
  /** Mô tả lý do bằng tiếng Anh, dành cho developer đọc. */
  detail: string;
}

export interface Result {
  verdict: Verdict;
  findings: Finding[];
}
