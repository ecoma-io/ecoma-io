/** Đọc payload JSON của hook từ stdin; JSON hỏng hoặc rỗng coi như không có gì để làm. */

import { readFileSync } from 'node:fs';

import type { HookPayload } from './payload.ts';

export function readHookPayload(): HookPayload {
  let text: string;
  try {
    text = readFileSync(0, 'utf8');
  } catch {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(text);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      return parsed;
    }
    return {};
  } catch {
    return {};
  }
}
